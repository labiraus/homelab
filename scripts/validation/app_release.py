"""Match an expected UAT publication to Flux and every ready Service backend, read-only."""
import argparse
import hashlib
import json
import re
import subprocess

REGISTRY = "ghcr.io/labiraus/homelab"
APPS = ("ui", "external", "mcp", "processor", "orchestrator")
INDEX = "application/vnd.oci.image.index.v1+json"
MANIFEST = "application/vnd.oci.image.manifest.v1+json"
CONFIG = "application/vnd.oci.image.config.v1+json"


def get(namespace, resource, *args):
    return json.loads(subprocess.check_output([
        "kubectl", "--request-timeout=10s", "-n", namespace, "get", resource, *args, "-o", "json",
    ]))


def require(ok, message):
    if not ok:
        raise ValueError(message)


def oci_json(repository, digest):
    require(re.fullmatch(r"sha256:[0-9a-f]{64}", digest), "invalid OCI descriptor digest")
    raw = subprocess.check_output([
        "docker", "buildx", "imagetools", "inspect", "--raw", f"{repository}@{digest}",
    ], timeout=45)
    require("sha256:" + hashlib.sha256(raw).hexdigest() == digest, "OCI descriptor bytes differ from digest")
    doc = json.loads(raw)
    require(doc["schemaVersion"] == 2, "unexpected OCI schema")
    return doc


def config_digest(repository, digest, node):
    # A bare CRI image ID can identify the configuration. Only accept one
    # proven reachable from this publication for the serving node's platform.
    doc = oci_json(repository, digest)
    if doc["mediaType"] == INDEX:
        info = json.loads(subprocess.check_output([
            "kubectl", "--request-timeout=10s", "get", "node", node, "-o", "json",
        ]))["status"]["nodeInfo"]
        matches = [item for item in doc["manifests"] if item["mediaType"] == MANIFEST
                   and item.get("platform", {}).get("os") == info["operatingSystem"]
                   and item["platform"].get("architecture") == info["architecture"]]
        require(len(matches) == 1, "expected one OCI manifest for the serving platform")
        doc = oci_json(repository, matches[0]["digest"])
    require(doc["mediaType"] == MANIFEST and doc["config"]["mediaType"] == CONFIG,
            "expected an OCI image configuration")
    return doc["config"]["digest"]


def ready(resource, role):
    status = resource.get("status", {})
    generation = resource["metadata"]["generation"]
    condition = next((c for c in status.get("conditions", []) if c["type"] == "Ready"), {})
    require(not resource["metadata"].get("deletionTimestamp") and not resource["spec"].get("suspend")
            and status.get("observedGeneration") == generation == condition.get("observedGeneration")
            and condition.get("status") == "True", f"{role} is not Ready at the current generation")
    return status


def verify(app, version, chart_digest, image_digest):
    require(app in APPS and re.fullmatch(r"0\.0\.0-uat\.[0-9]+", version), "expected an app and exact UAT version")
    require(all(re.fullmatch(r"sha256:[0-9a-f]{64}", d) for d in (chart_digest, image_digest)),
            "expected two full sha256 digests")
    source = get("flux-system", "ocirepository", app)
    artifact = ready(source, "OCIRepository").get("artifact", {})
    require(source["spec"]["url"] == f"oci://{REGISTRY}/charts/{app}"
            and artifact.get("revision") == f"{version}@{chart_digest}", "Flux has not fetched the expected chart")
    release = get("flux-system", "helmrelease", app)
    status = ready(release, "HelmRelease")
    ref = release["spec"]["chartRef"]
    require(release["spec"]["targetNamespace"] == "homelab" and ref["kind"] == "OCIRepository"
            and ref["namespace"] == "flux-system" and ref["name"] == app, "unexpected Helm chart reference or target")
    current = next(iter(status.get("history", [])), {})
    service = f"homelab-{app}"
    require(current.get("name") == service and current.get("namespace") == "homelab"
            and current.get("status") == "deployed" and current.get("chartName") == app
            and current.get("appVersion") == version and current.get("chartVersion", "").split("+")[0] == version
            and current.get("ociDigest") == chart_digest, "installed Helm revision differs from the expected publication")

    deployment = get("homelab", "deployment", service)
    desired = deployment["spec"]["replicas"]
    state = deployment["status"]
    require(desired > 0 and not deployment["metadata"].get("deletionTimestamp")
            and state.get("observedGeneration") == deployment["metadata"]["generation"]
            and all(state.get(k) == desired for k in ("replicas", "readyReplicas", "availableReplicas", "updatedReplicas")),
            "Deployment rollout incomplete")
    slices = get("homelab", "endpointslices", "-l", f"kubernetes.io/service-name={service}")
    backends = {}
    for group in slices["items"]:
        for endpoint in group["endpoints"]:
            conditions = endpoint["conditions"]
            target = endpoint["targetRef"]
            require(conditions.get("ready") is True and not conditions.get("terminating")
                    and target["kind"] == "Pod" and target["namespace"] == "homelab", "Service endpoint not ready")
            backends[target["uid"]] = target["name"]
    require(len(backends) == desired, "Service endpoint count differs from the desired replica count")
    repository = f"{REGISTRY}/{app}"
    for uid, name in backends.items():
        pod = get("homelab", "pod", name)
        require(pod["metadata"]["uid"] == uid and not pod["metadata"].get("deletionTimestamp")
                and any(c["type"] == "Ready" and c["status"] == "True" for c in pod["status"]["conditions"]),
                "Service endpoint Pod changed, is terminating or is not Ready")
        container = next((c for c in pod["status"]["containerStatuses"] if c["name"] == app), {})
        require(container.get("ready") is True and container.get("image") == f"{repository}:{version}",
                "serving container differs from expected image")
        image_id = container["imageID"]
        if image_id != f"{repository}@{image_digest}":
            require(re.fullmatch(r"sha256:[0-9a-f]{64}", image_id)
                    and image_id == config_digest(repository, image_digest, pod["spec"]["nodeName"]),
                    "serving container differs from expected image")
    return sorted(backends.values())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", choices=APPS)
    parser.add_argument("version")
    parser.add_argument("chart_digest")
    parser.add_argument("image_digest")
    args = parser.parse_args()
    try:
        pods = verify(**vars(args))
    except (KeyError, TypeError, AttributeError, json.JSONDecodeError):
        parser.error("missing or invalid Kubernetes fields")
    except (OSError, subprocess.SubprocessError):
        parser.error("Kubernetes or OCI descriptor read failed")
    except ValueError as exc:
        parser.error(str(exc))
    print(f"Matched {args.app} {args.version} to Flux, Helm and {len(pods)} serving Pod(s)")
    print("\n".join(pods))


if __name__ == "__main__":
    main()
