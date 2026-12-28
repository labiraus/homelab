# Helm and Flux rules

Apply the root policy and these directory-specific constraints.

## Working Rules

- Preserve the current top-level split: `apps/`, `bootstrap/`, `data/`, `infra/`, `libraries/`, `observability/`. There is no current `workloads/` directory; discover actual chart paths before choosing an edit target.
- Put only cluster-fabric prerequisites in `bootstrap/`; utility controllers or shared services that other workloads consume but the cluster does not need in order to function belong in `infra/`.
- Prefer reusable templates and consistent values structure over copy-pasted chart logic.
- When changing chart inputs or outputs, update values files, templates, and operator docs together.
- Treat Flux-facing bootstrap charts as part of the delivery contract; avoid one-off behavior that breaks repository or secret conventions.
- SeaweedFS is the external Ansible-managed target on `svartalfheim:8333`; do not add an in-cluster object store. Until migration/restore gates pass, normal publication retains port-9000 source settings; target endpoints, Secrets and egress are prepared together in explicit `values-seaweedfs.yaml` overlays. Do not make routine app publication perform an unverified storage cutover. Follow `docs/storage.md`; application `MINIO_*` keys remain compatibility names for S3 clients.
- The `oauth2-proxy` chart and Service names also carry Pomerium. Verify the actual image, Secret references and provider setting. Keep raw Pomerium MCP issuance private to external and preserve the public consent and revocation boundary. See [cutover](../docs/authentication.md#pomerium-cutover).
- Keep secret handling indirect where possible: reference existing secrets or generated values rather than committing literal credentials.
- Treat git push as the deployment trigger for charts in normal operation. Chart build and publication are performed by `.github/workflows/helm-all.yml`, and Flux deploys from the published OCI artifacts rather than from local chart files.
- For app-backed charts, remember that container publication and chart publication move together. The app workflows publish a new container image and then publish the corresponding chart with the matching app version, so image and chart changes should stay aligned.

## Delivery

Read [development](../docs/development.md) and [operations](../docs/operations.md) for OCI/Flux publication and effective-value checks. Read [testing](../docs/testing.md) before changing platform/controller fixtures. Preserve those procedures and acceptance boundaries.

## Naming And Values Conventions

- Chart names should stay aligned with their directory names and the Flux release names that reference them.
- A future miscellaneous-workload directory must be an explicit layout change, not an assumed existing chart location.
- OCI charts are published under the repo naming pattern `oci://ghcr.io/labiraus/homelab/charts/<chart-name>`.
- For GHCR-backed deployment, effective values are a combination of `values.yaml` and `values-ghcr.yaml`.
- Empty/comment-only/null overlays must preserve base defaults during packaging. Use `scripts/build/merge-helm-values.sh` and run `bash scripts/build/test-helm-values.sh`; source `helm template -f` checks alone do not prove the published archive retains defaults. Reject non-map and multi-document values before replacing an output file.
- For EKS-style deployment, effective values are a combination of `values.yaml` and `values-ecr.yaml`.
- `values.yaml` is the base/default layer. Environment-specific files such as `values-ghcr.yaml` and `values-ecr.yaml` provide the registry or platform-specific overrides.
- If a chart changes image registry assumptions, secret references, or environment-specific config values, check all values variants, not only `values.yaml`.
- For charts that use `generatedSecrets[*].stringData[*].fromSecretRef`, local/CI render checks should set `global.allowMissingGeneratedSecretRefs=true` so missing live Secrets render as placeholders. Do not set that flag for real deployment checks; normal renders should fail if source Secrets are unavailable.

## Repo-Specific Notes

- `libraries/commonapi/` is the shared chart template library
- Its Istio resources are in `libraries/commonapi/templates/_istio.tpl`; discover template paths with `rg --files` before reading them rather than deriving filenames from Kubernetes kinds.
- OAuth2 reverse proxying must preserve the public Host header for Worldbuilder's same-origin writes. Keep `OAUTH2_PROXY_PASS_HOST_HEADER=true` together with the proxy-scoped mesh VirtualService in `infra/oauth2-proxy/templates/upstream-routing.yaml`. Preserving Host without the route sends requests through passthrough and fails against STRICT mTLS. Verify the actual public Host/Origin pair through the proxy identity; do not bypass application origin checks.
- bootstrap charts define how Flux discovers and deploys workloads
- values files under `values/` complement this directory and should be checked when chart behavior changes
- Bootstrap Flux charts create `OCIRepository` and `HelmRelease` resources that point at published chart artifacts, typically using the `ghcr-creds` secret for authenticated GHCR access.
- A wrapper chart must give its nested HelmRelease a different namespace/name from the wrapper's own HelmRelease. The Prometheus wrapper is `flux-system/prometheus`; its upstream child is `flux-system/prometheus-stack`, retaining Helm release name `prometheus`. Otherwise reconciliation tries to overwrite its own chartRef with a chart spec.
- A newer GitHub run ID does not prove newer source: a delayed Helm dispatcher promoted old MCP source after the auth fix. Dispatch the current branch revision and refuse application publication when relevant source/chart/shared-library/build files differ from that branch. During recovery, pin the verified MCP artifact with `mcp.chartVersion` until the replacement's actual security behavior is observed.
- The `helm-all.yml` workflow tests charts on non-main branches and publishes them to GHCR on `main` and `dev`.
- If a chart directory contains `values-ghcr.yaml`, the Helm CI pipeline uses that file for GHCR packaging; otherwise it falls back to `values.yaml`.
- The upstream NATS chart deployed here uses Helm release name `nats` in namespace `nats`, which yields service DNS like `nats-nats.nats.svc.cluster.local`; do not assume the broker service is `nats.nats.svc.cluster.local`.
- Verify vLLM's live `model-cache` volume before assuming retained weights. The activation profile enables a PVC, but base deployments can still use `emptyDir`; an ordinary replacement then needs a fresh download. Inspect startup/download progress before repeating restarts.

## Flux Troubleshooting

- Check Longhorn's running manager version independently of a failed chart version. Advance one minor per verified rollout and keep the pre-upgrade hook enabled. See [release recovery](../docs/recovery.md#longhorn-and-nats-release-recovery).
- Verify Longhorn CSI DaemonSet identity, deletion timestamp and ready Pods on each current worker. A deleting DaemonSet can retain stale ready counts. Keep control-plane cleanup distinct from writer fencing.
- Start by identifying the owning Flux objects: the `OCIRepository` that fetches the chart and the `HelmRelease` that applies it.
- If a deployment is stale, check whether the chart was actually published by GitHub Actions before assuming Flux is broken.
- Check Flux controller scheduling and renewed leader leases after a node outage. A live-only hostname pin can strand the Helm controller on a failed worker; old Ready release conditions do not prove ongoing reconciliation. Follow the diagnosed selector-recovery procedure in `docs/recovery.md`.
- Before draining a worker, compare live UI, external and orchestrator hostname selectors with installed manifests and post-renderers. Stale overrides can strand all three on the GPU worker. Preserve vLLM's required GPU placement. See [rolling restarts](../docs/recovery.md#rolling-proxmox-restarts).
- If Flux cannot fetch the chart, inspect the `OCIRepository` first for bad repository URLs, wrong tags or semver filters, or auth failures against `ghcr-creds`.
- If Flux fetches the chart but the workload does not update, inspect the `HelmRelease` next for values/rendering errors or Kubernetes apply failures.
- When troubleshooting app deployments, verify that the app workflow published both the image and the chart with the expected matching version.
- When troubleshooting values issues, reason from base plus overlay: `values.yaml` + `values-ghcr.yaml` for GHCR, or `values.yaml` + `values-ecr.yaml` for EKS.
- Include explicit parent HelmRelease values in that calculation. `bootstrap/flux-bootstrap` supplies Istio's auth provider again and overrides the child chart defaults; keep both rendered provider configurations aligned in the publication regression.
- Check the bootstrap charts under `helm/bootstrap/` when the problem looks systemic across many releases, since those charts define shared Flux repository and release behavior.
- Be cautious about assuming a local chart edit is live in-cluster. If the chart was not published and reconciled through Flux, the cluster may still be running the previous OCI artifact.

## Additional safeguards

- Helm `required` does not reject an empty list in the locally verified Helm version. Security-sensitive principal lists must explicitly test `empty` and reject wildcard entries; include negative render tests.
- Worldbuilder's browser principal must be exact too: reject any `*` before rendering its `notPrincipals` DENY boundary, with missing, wildcard-only and partial-wildcard refusal checks.

- The Kubernetes 1.37 API-only fixture needs `endpoint-reconciler-type=none` to retain loopback binding. Never widen its listener or point it at an existing cluster to resolve endpoint validation failures; controller/networking fixtures remain separate.

- Offline CRD checks must fail on missing schemas. Some upstream charts render CRDs from templates, so `helm show crds` can be empty; use `helm template --include-crds`. Set `HELM_CACHE_HOME` for temporary writable caches. `scripts/worldbuilder/test-platform.sh` validates the Worldbuilder render matrix against a disposable pinned API server, including built-ins/CEL/strict fields. Keep source CRDs unchanged and operator kubeconfig unused; source validation does not establish installed versions, external webhooks or controller reconciliation. CI gates app and Helm publication on this check.

- Worldbuilder observability stays opt-in until scraper namespace/Pod labels/mTLS principal, monitor discovery and datasource UID are observed. Keep STRICT mTLS, exact metric-only identity boundaries and existing dashboard providers. Grafana file provisioning does not substitute manual-import `__inputs`: bind the UID explicitly and package one dashboard JSON source in the Prometheus chart. Compare selected upstream chart mounts/CRDs and execute the disposable metric/dashboard gate before publication.
- Public monitoring CRDs can contain a legal bare `=` enum. Use the repository's Kubernetes-aware safe structural loader; do not rewrite the source enum or bypass the API-server validation gate to accommodate a YAML parser error.

- Check the live Grafana Deployment strategy before enabling a single-writer volume. A valid Recreate render can conflict with a retained rollingUpdate field. Verify each store independently after a partial rollout. See [monitoring migration](../docs/recovery.md#migrating-a-running-monitoring-stack).
- Prometheus persistence remains opt-in and requires an exact observed stack version, explicit storage class, capacity and retention. Preserve upstream storage defaults while disabled and keep the admin API disabled in published settings. Validate composed dashboard/storage renders and the separate synthetic WAL/snapshot recovery gate; a scrape or Pod restart alone cannot prove retained history.

- Use the Istio wrapper’s `upstream` values for both child chart versions, schema export and the mesh fixture. Keep those wrapper settings out of the values forwarded to istiod. The old Google Storage Helm endpoint has retired.
- Istiod 1.30.5 supports this repository’s nested `pilot` values through its `zzy_descope_legacy.yaml` helper. Rendering the actual chart preserves `autoscaleMax: 3` and the alpha-Gateway environment flag. Do not infer that legacy inputs are ignored merely because a deployment template reads top-level fields; inspect compatibility helpers and compare effective renders before migrating values.

- Parent HelmRelease values replace child allowlist arrays. When granting a new service access to OpenSearch, update and render both `data/opensearch` and `bootstrap/flux-data`, then inspect the effective live policy. A correct child chart alone was overwritten during relay recovery.
- Adding the first Istio ALLOW policy switches the entire selected workload to default deny. Preserve existing browser/service routes explicitly when adding an endpoint-specific policy, and test those routes alongside the new identity boundaries.
- Preserve bounded per-request CSRF cookies in oauth2-proxy. A background `/sw.js` redirect replaced the shared Google login cookie before callback. Check the rendered Deployment and follow [callback diagnosis](../docs/authentication.md#google-callback-403) without exposing callback queries.
- Run `scripts/build/test-helm-values.sh` when changing bootstrap auth providers as well as the manifest gate. Match providers by name, not list position; the publication parity regression otherwise rejects a valid additional provider.
- Flux's JSON values boundary can make numeric Helm values floating point. Convert integer environment settings explicitly through `int64` before formatting, and test composed parent-to-child JSON values; `--set` integer fixtures missed a live allowance rendered as `1e+06`.
- Validate embedding batches through the actual AI gateway, including the configured maximum batch. Envoy's default 32 KiB client buffer rejected otherwise successful multi-vector responses with `response_payload_too_large`; size the private gateway buffer explicitly and keep the backend batch/input limits enforced.

- Envoy Gateway 1.7 maps an unprivileged managed listener on Service port 80 to Pod port 10080. Inference NetworkPolicy ingress/egress must allow the actual Pod target port, not proxy port 8080 or Service port 80; verify generated Service/Deployment behavior in the controller fixture.
