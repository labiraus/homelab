#!/usr/bin/env bash
# Fetch/render public schema artifacts only. No Kubernetes connection or mutation.
set -euo pipefail
schema_dir=${1:-$(mktemp -d /tmp/worldbuilder-crds-XXXXXX)}
mkdir -p "$schema_dir/helm-cache/repository"
export HELM_CACHE_HOME="$schema_dir/helm-cache"
helm template cnpg cloudnative-pg --version 0.29.2 --repo https://cloudnative-pg.github.io/charts --include-crds > "$schema_dir/cnpg.yaml"
helm template keda keda --version 2.21.2 --repo https://kedacore.github.io/charts --include-crds > "$schema_dir/keda.yaml"
istio_values="$(dirname "$0")/../../helm/bootstrap/istio/values.yaml"
istio_source=$(python3 - "$istio_values" <<'PYTHON'
import pathlib, sys, yaml
source = yaml.safe_load(pathlib.Path(sys.argv[1]).read_text())['upstream']
print(source['version'], source['repository'])
PYTHON
)
read -r istio_version istio_repo <<< "$istio_source"
helm template istio base --version "$istio_version" --repo "$istio_repo" --include-crds > "$schema_dir/istio.yaml"
helm template ai-crds oci://docker.io/envoyproxy/ai-gateway-crds-helm --version v1.2.0 --include-crds > "$schema_dir/ai-gateway.yaml"
helm pull kube-prometheus-stack --version 92.14.1 --repo https://prometheus-community.github.io/helm-charts --untar --untardir "$schema_dir/stack-chart"
helm template prometheus "$schema_dir/stack-chart/kube-prometheus-stack" --kube-version 1.37.0 --include-crds > "$schema_dir/prometheus.yaml"
python3 "$(dirname "$0")/fetch_schemas.py" "$schema_dir" "$istio_version"
printf 'Schema artifacts: %s\n' "$schema_dir"
