"""Fetch public Flux and Envoy schemas and record the complete schema inventory."""
import hashlib
from http.client import IncompleteRead
import json
from pathlib import Path
import sys
import time
from urllib.error import HTTPError, URLError
from urllib.request import urlopen


FLUX = "v2.10.0"
ENVOY = "v1.9.3"
ATTEMPTS = 4


def download(url):
    """Retry only transient failures of these read-only public downloads."""
    for attempt in range(1, ATTEMPTS + 1):
        try:
            with urlopen(url, timeout=30) as response:
                return response.read()
        except HTTPError as error:
            error.close()
            if error.code not in (408, 429, 500, 502, 503, 504) or attempt == ATTEMPTS:
                raise
            reason = f"HTTP {error.code}"
        except (URLError, TimeoutError, ConnectionError, IncompleteRead) as error:
            cause = error.reason if isinstance(error, URLError) else error
            if not isinstance(cause, (TimeoutError, ConnectionError, IncompleteRead)) or attempt == ATTEMPTS:
                raise
            reason = type(cause).__name__
        delay = 2 ** (attempt - 1)
        print(f"{url} returned {reason} (attempt {attempt}/{ATTEMPTS}), retrying in {delay}s", file=sys.stderr)
        time.sleep(delay)


def export(out, istio):
    flux_url = f"https://github.com/fluxcd/flux2/releases/download/{FLUX}/install.yaml"
    base = f"https://raw.githubusercontent.com/envoyproxy/gateway/{ENVOY}/charts/gateway-helm/charts/crds/crds/"
    schemas = {"flux.yaml": download(flux_url)}
    for name in ("gatewayapi-crds.yaml", "generated/gateway.envoyproxy.io_backends.yaml",
                 "generated/gateway.envoyproxy.io_envoyproxies.yaml",
                 "generated/gateway.envoyproxy.io_clienttrafficpolicies.yaml"):
        schemas["envoy-" + Path(name).name] = download(base + name)

    for filename, content in schemas.items():
        (out / filename).write_bytes(content)
    versions = {"envoyGateway": ENVOY, "envoyAI": "v1.2.0", "cnpgChart": "0.29.2",
                "kedaChart": "2.21.2", "istioComparison": istio, "flux": FLUX,
                "prometheusStackComparison": "92.14.1"}
    hashes = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(out.glob("*.yaml"))}
    (out / "sources.json").write_text(json.dumps({"versions": versions, "sha256": hashes}, indent=2) + "\n")


if __name__ == "__main__":
    export(Path(sys.argv[1]), sys.argv[2])
