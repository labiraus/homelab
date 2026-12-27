#!/usr/bin/env python3
"""Prepare new Pomerium credentials on the selected context, never rotate in place."""
import argparse
import base64
import json
from pathlib import Path
import secrets
import subprocess
import tempfile

HOST = "app-db-rw.data.svc.cluster.local"
DB = ("data", "pomerium-credentials")
RUNTIME = ("homelab", "pomerium-runtime")


def kubectl(context, namespace, *args, payload=None):
    cmd = ["kubectl", "--context", context, "--request-timeout=15s", "-n", namespace, *args]
    result = subprocess.run(cmd, input=payload, capture_output=True)
    if result.returncode:
        # Admission or validation errors may include Secret data.
        raise SystemExit(f"kubectl {args[0]} failed in {namespace}. Inspect resource names before retrying.")
    return result.stdout


def certificate(context, name, key):
    return base64.b64decode(kubectl(context, "data", "get", "secret", name,
                                    "-o", 'go-template={{index .data "' + key + '"}}'), validate=True)


def prepare(context, create):
    ca = certificate(context, "app-db-ca", "ca.crt")
    server = certificate(context, "app-db-server", "tls.crt")
    with tempfile.TemporaryDirectory() as directory:
        pem = Path(directory) / "ca.crt"
        pem.write_bytes(ca)
        subprocess.run(["openssl", "verify", "-CAfile", str(pem), "-verify_hostname", HOST],
                       input=server, check=True)
    for namespace, name in (DB, RUNTIME):
        if kubectl(context, namespace, "get", "secret", name, "--ignore-not-found", "-o", "name"):
            raise SystemExit(f"Refusing to replace existing {namespace}/{name}. Check both Secrets.")
    password = secrets.token_urlsafe(36)
    url = f"postgresql://pomerium:{password}@{HOST}:5432/pomerium?sslmode=verify-full&sslrootcert=/etc/labiraus/ca.crt"

    def secret(names, data, kind="Opaque"):
        namespace, name = names
        return {"apiVersion": "v1", "kind": "Secret", "type": kind,
                "metadata": {"name": name, "namespace": namespace}, "stringData": data}

    pair = [
        secret(DB, {"username": "pomerium", "password": password}, "kubernetes.io/basic-auth"),
        secret(RUNTIME, {key: base64.b64encode(secrets.token_bytes(32)).decode()
                         for key in ("COOKIE_SECRET", "SHARED_SECRET")} |
               {"ca.crt": ca.decode(), "DATABROKER_STORAGE_CONNECTION_STRING": url}),
    ]
    for mode in (["server", "none"] if create else ["server"]):
        for obj in pair:
            metadata = obj["metadata"]
            kubectl(context, metadata["namespace"], "create", "--dry-run=" + mode,
                    "-o", "name", "-f", "-", payload=json.dumps(obj).encode())
            action = "Validated" if mode == "server" else "Created"
            print(f"{action} {metadata['namespace']}/{metadata['name']}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--context", required=True)
    parser.add_argument("--create", action="store_true", help="Create both Secrets after server dry-run")
    args = parser.parse_args()
    prepare(args.context, args.create)
