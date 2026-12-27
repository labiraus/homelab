"""Compose the three Flux releases and adapt only endpoints for a loopback test."""
import os
from pathlib import Path
import re
import subprocess
import sys

import yaml

out = Path(sys.argv[1])
os.environ["KUBECONFIG"] = os.devnull
(out / "dockerconfig.json").write_text('{"auths":{}}')


def render(chart, *args, refuse=None):
    command = ["helm", "template", "homelab-" + chart.name, str(chart),
               "--set", "global.allowMissingGeneratedSecretRefs=true", *args]
    result = subprocess.run(command, text=True, capture_output=True)
    if refuse:
        assert result.returncode and refuse in result.stderr, refuse
        return
    if result.returncode:
        raise RuntimeError(result.stderr)
    return [d for d in yaml.safe_load_all(result.stdout) if d]


def one(resources, kind, name=None):
    matches = [r for r in resources if r["kind"] == kind and
               (not name or r["metadata"]["name"] == name)]
    assert len(matches) == 1, (kind, name)
    return matches[0]["spec"]


def compose(group, component):
    parent = Path("helm/bootstrap/flux-" + group)
    chart = Path("helm") / group / component
    args = ["-f", str(parent / "values-ghcr.yaml"),
            "--set-file", "imagePullSecret.dockerconfigjson=" + str(out / "dockerconfig.json")]
    if group != "data":
        args.extend(["-f", str(parent / "values-pomerium.yaml")])
    release = one(render(parent, *args), "HelmRelease", component)
    values = out / (component + ".yaml")
    values.write_text(yaml.safe_dump(release["values"]))
    args = ["-f", str(values)]
    if (chart / "values-ghcr.yaml").exists():
        args[:0] = ["-f", str(chart / "values-ghcr.yaml")]
    return render(chart, *args)


proxy = Path("helm/infra/oauth2-proxy")
render(proxy, "--set", "pomerium.enabled=true", refuse="pomerium.secret")
render(proxy, "--set", "pomerium.enabled=true,pomerium.secret=test,security.istio.peerAuthentication.mode=PERMISSIVE",
       refuse="STRICT")
render(Path("helm/apps/external"), "--set", "nativeOAuth.provider=pomerium", refuse="canonical")
render(Path("helm/apps/external"), "--set", "nativeOAuth.provider=invalid", refuse="nativeOAuth.provider")
render(Path("helm/data/postgres"), "--set", "pomerium.enabled=true", refuse="pomerium.passwordSecret")
db = compose("data", "postgres")
database = one(db, "Database")
assert database["name"] == database["owner"] == "pomerium"
assert database["databaseReclaimPolicy"] == "retain"
cluster = one(db, "Cluster")
role = next(r for r in cluster["managed"]["roles"] if r["name"] == "pomerium")
assert role["login"] and role["passwordSecret"]["name"] == "pomerium-credentials"
assert not any(role[k] for k in ("inherit", "superuser", "createdb", "createrole", "replication", "bypassrls", "inRoles"))
assert cluster["postgresql"]["pg_hba"][0] == "hostssl pomerium pomerium all scram-sha-256"
ingress = one(db, "NetworkPolicy")["ingress"][0]
assert any(peer["podSelector"]["matchLabels"].get("labiraus.com/auth-provider") == "pomerium"
           and peer["namespaceSelector"]["matchLabels"]["kubernetes.io/metadata.name"] == "homelab"
           for peer in ingress["from"])

external = compose("apps", "external")
app = one(external, "Deployment")["template"]["spec"]["containers"][0]
assert {"name": "MCP_OAUTH_PROVIDER", "value": "pomerium"} in app["env"]
route = one(external, "HTTPRoute", "homelab-external-native-oauth")
assert {"path": {"type": "Exact", "value": "/mcp-oauth/complete"}} in route["rules"][0]["matches"]
private = one(external, "AuthorizationPolicy", "homelab-external-native-oauth-cookie-check")["rules"][0]
assert private["from"][0]["source"]["principals"] == ["cluster.local/ns/homelab/sa/homelab-external"]
assert private["to"][1]["operation"]["paths"] == ["/.pomerium/mcp/register", "/.pomerium/mcp/token"]

resources = compose("infra", "oauth2-proxy")
container = one(resources, "Deployment")["template"]["spec"]["containers"][0]
assert "envFrom" not in container
assert {v["valueFrom"]["secretKeyRef"]["name"] for v in container["env"]} == {"pomerium-runtime", "oauth2-proxy-google"}
policy = one(resources, "AuthorizationPolicy", "homelab-oauth2-proxy-issuer-private")
assert policy["action"] == "DENY" and policy["rules"][0]["from"][0]["source"]["notPrincipals"] == private["from"][0]["source"]["principals"]
assert "/.pomerium/mcp/*" in policy["rules"][0]["to"][0]["operation"]["paths"]
assert re.fullmatch(r"pomerium/pomerium@sha256:[a-f0-9]{64}", container["image"])
(out / "image").write_text(container["image"])
config = yaml.safe_load(next(r for r in resources if r["kind"] == "ConfigMap")["data"]["config.yaml"])
assert config["idp_provider"] == "google" and config["databroker_storage_type"] == "postgres"
config["idp_provider"] = "oidc"
config["idp_provider_url"] = "http://127.0.0.1:9080"
config["authenticate_service_url"] = "https://mcp.fixture.invalid"
for route in config["routes"]:
    assert route["from"] == "https://mcp.labiraus.com"
    route["from"] = config["authenticate_service_url"]
    if "to" in route:
        assert route["to"] in ("http://homelab-external.homelab.svc.cluster.local:80",
                               "http://homelab-ui.homelab.svc.cluster.local:80")
        route["to"] = "http://127.0.0.1:9081"
(out / "config.yaml").write_text(yaml.safe_dump(config))
print("PASS composed Pomerium routes, Secrets, mesh principals, PostgreSQL and refusal checks")
