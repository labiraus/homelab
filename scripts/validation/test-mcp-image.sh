#!/usr/bin/env bash
# Check an immutable GHCR candidate before changing the Flux chart pin.
set -euo pipefail
version=${1:?provide the exact 0.0.0-uat.RUN_ID tag}
revision=${2:?provide the expected full Git commit}
[[ $version =~ ^0\.0\.0-uat\.[0-9]+$ && $revision =~ ^[0-9a-f]{40}$ ]] || {
    echo "Expected an exact UAT version and a full source revision" >&2
    exit 1
}
image="ghcr.io/labiraus/homelab/mcp:$version"
probe_image=python:3.15.2-alpine3.24@sha256:0f9552bb28711333da16915ec146f5e6bb44a7fdac9ced15dc17c2e0206346dd
repo=$(cd "$(dirname "$0")/../.." && pwd)
work=$(mktemp -d)
server=''
probe=''
cleanup() {
    local rc=$?
    if [[ -n $probe ]]; then docker rm -f -v "$probe" >/dev/null || rc=1; fi
    if [[ -n $server ]]; then docker rm -f -v "$server" >/dev/null || rc=1; fi
    rm -rf -- "$work"
    exit "$rc"
}
trap cleanup EXIT
helm pull oci://ghcr.io/labiraus/homelab/charts/mcp --version "$version" --destination "$work"
chart="$work/mcp-$version.tgz"
helm show chart "$chart" > "$work/chart.yaml"
python3 - "$repo" "$work" "$version" "$revision" <<'PY'
from pathlib import Path
import sys
import yaml

repo, work, version, revision = sys.argv[1:]
chart = yaml.safe_load((Path(work) / "chart.yaml").read_text())
if not (chart["name"] == "mcp" and chart["appVersion"] == chart["version"] == version
        and chart["annotations"]["homelab.labiraus.com/source-revision"] == revision):
    raise SystemExit("MCP chart version or revision mismatch")
values = yaml.safe_load((Path(repo) / "helm/bootstrap/flux-apps/values.yaml").read_text())
(Path(work) / "values.yaml").write_text(yaml.safe_dump(values["mcp"]["values"]))
PY
helm template homelab-mcp "$chart" -n homelab -f "$work/values.yaml" \
    --set global.allowMissingGeneratedSecretRefs=true > "$work/render.yaml"
python3 - "$work/render.yaml" "$image" <<'PY'
import sys
import yaml

with open(sys.argv[1]) as render:
    deployment, = (d for d in yaml.safe_load_all(render) if d and d["kind"] == "Deployment")
container, = deployment["spec"]["template"]["spec"]["containers"]
env = {v["name"]: v.get("value") for v in container["env"]}
if (container["image"] != sys.argv[2] or env.get("WORLDBUILDER_MCP_ENABLED") != "true"
        or env.get("MCP_OAUTH_ISSUER_URL") != "https://mcp.labiraus.com"):
    raise SystemExit("MCP chart did not select the expected image and authentication mode")
PY
docker pull "$image"
docker pull "$probe_image"
id=$(docker image inspect "$image" --format '{{.Id}}')
actual=$(docker image inspect "$id" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')
[[ $actual == "$revision" ]] || { echo "MCP source revision mismatch: $actual" >&2; exit 1; }
echo "Testing $version at $actual ($id)"
# Share only the candidate's loopback network. Neither container mounts files,
# exposes ports, receives real credentials or has a route to the estate.
limits=(--read-only --cap-drop ALL --security-opt no-new-privileges --pids-limit 128 --memory 256m)
server=$(docker create "${limits[@]}" --network none \
    -e API_BASE_URL=http://127.0.0.1:9080 \
    -e MCP_OAUTH_ISSUER_URL=https://fixture.invalid \
    -e WORLDBUILDER_MCP_ENABLED=true \
    -e WORLDBUILDER_MCP_KEY=fixture-only-no-production-authority "$id")
docker start "$server" >/dev/null
probe=$(docker create "${limits[@]}" --network "container:$server" --user 65534:65534 \
    "$probe_image" python3 -IBu -c "$(cat "$repo/scripts/validation/mcp_image_probe.py")" "$version")
# The Docker attach stream can close before the final line arrives. Inspect the
# actual exit status and complete log before accepting either transport.
docker start "$probe" >/dev/null
code=$(timeout 90 docker wait "$probe")
docker logs "$probe" | tee "$work/check.log"
[[ $code == 0 ]]
grep -Fxq 'PASS both MCP transports' "$work/check.log"
