# Operations and deployment

Use the existing CI/OCI/Flux workflow. App HelmReleases live in `flux-system` and
target workloads in `homelab`; discover resource namespaces independently. Both
`main` and `dev` publish the watched `uat` series, so `dev` is not an isolated estate.
This guide is a procedure, not authorization to execute it or a current health report.
See [status](status.md) for dated evidence and remaining gates.

Chart discovery checks both sides of moves and maps removed files to their
surviving parent chart. Changes under a local library also select its consumers.
Removing a whole chart still requires a separate retirement plan.

The Istio wrapper pins base and istiod together at 1.31.6 using the
[replacement upstream repository](https://istio.io/latest/blog/2026/retirement-of-gcp/).
Keep `helm/bootstrap/istio/values.yaml` and both child releases aligned. The
schema exporter and mesh fixture read the same URL and version. Check the
`istio` HelmRepository in `flux-system` separately from the last successful
HelmRelease. A failed index refresh can leave old releases reporting Ready.

Keep the alpha Gateway API watch disabled in both the parent and Istio
wrapper. Gateway API 1.6.3 standard serves UDPRoute at v1. The
[Istio 1.31.6 alpha collection](https://github.com/istio/istio/blob/1.31.6/pkg/config/schema/collections/collections.gen.go)
requests v1alpha2 and blocks discovery readiness while its informer retries.
Check the served versions and the new istiod Pod's cache sync logs before
advancing the mesh. Verify the public HTTPRoutes after reconciliation.

## Read-only discovery

Verify the intended context, actual installed identities and source revisions first:

```bash
kubectl config current-context
kubectl cluster-info
kubectl get nodes -o wide
flux get all -A
kubectl get ocirepositories.source.toolkit.fluxcd.io -A
kubectl get helmreleases.helm.toolkit.fluxcd.io -A
kubectl -n flux-system get helmrelease external orchestrator processor ui postgres
kubectl -n data get cluster app-db
kubectl -n data get scheduledbackup,backup
kubectl get pvc -A
kubectl get storageclass
kubectl -n homelab get deployment,serviceaccount,networkpolicy
kubectl -n homelab get peerauthentication,authorizationpolicy
```

Inspect app logs and broker/storage readiness within the relevant namespaces. Use
Labiraus MCP alongside local `psql`, app logs and Flux evidence when evaluating the
deployed application. List Secret metadata only. Match source labels, image/chart
digests and installed revisions to the exact CI run. Current GHCR actions stamp
source and publish digests; that does not create or verify artifact signatures.

For UI, external, processor, orchestrator or MCP, take the expected tag and
both full `sha256:` digests from the reviewed publication. Confirm the source
revision in the chart annotation and image label. Run the [read-only release
check](../scripts/validation/app_release.py) against the intended kubectl context.

```bash
python3 scripts/validation/app_release.py "$APP" "$TAG" "$CHART_DIGEST" "$IMAGE_DIGEST"
```

Use the OCI chart manifest digest from `helm pull`. The local archive
checksum and Flux artifact file digest describe different bytes. Use the repository digest from
`docker pull` for the image. The check matches current Ready generations,
the fetched chart and deployed Helm history, Deployment rollout, EndpointSlice
targets and each serving Pod's UID, readiness, image tag and digest.
A runtime can report a bare [image configuration ID](https://github.com/opencontainers/image-spec/blob/main/config.md#imageid).
In that case the checker reads the node platform and uses
[`docker buildx imagetools inspect --raw`](https://docs.docker.com/reference/cli/docker/buildx/imagetools/inspect/)
by digest. It verifies the SHA-256 of the raw publication and any selected
platform manifest before comparing the configuration digest. Missing or
ambiguous platform data fails the check. Continue supplying the original
repository digest. Multiple addresses for one Pod count once. A rolling update can fail this snapshot
check. Inspect each layer before taking action. A match still needs application
logs and the relevant public and authenticated journeys.

Use the devcontainer local `psql` path (`make postgres`, or the refreshed
[private cache](secrets.md#generated-local-secrets) for scripted checks).
Reserve database-pod execution for when local transport is
unavailable. Read schema versions, ownership and grants before proposing migration.
A previously installed identity must not be replaced just because a local cache is
missing. Never run the destructive legacy auth seed against a populated registry.

## Publication and activation

1. Require healthy backup/WAL coverage and an isolated restore of the relevant
   recovery point before schema or storage changes. A manifest or Ready Pod is
   insufficient. Follow [recovery](recovery.md).
2. Rehearse populated upgrades with independent migration ownership and dedicated
   non-owner runtime roles. On schema 10, deploy and verify compatible external
   and generation-worker binaries accepting **10 and 11** before upgrading.
   Apply ordered migrations through `011_up.sql` and `grants.sql` as the schema
   owner. Activate 011 and its grants together. Check the relay still has no
   access to private drafts. Keep compatible binaries after upgrading.
   Apply `auth-grants.sql` separately as its existing owner/operator.
   No application or Helm hook installs schemas. See [SQL](../sql/worldbuilder/README.md).
3. Preserve existing managed Secrets. External alone receives canon-write credentials;
   relay can read published snapshots/outbox only. Processor/MCP never receive
   canon owner/runtime credentials. Close migration-owner login after use.
4. Render the effective parent/child values, including GHCR overlays. Verify exact
   browser/MCP/worker principals, proxy header sanitization, STRICT mTLS and refusal
   of wildcard or empty identities. Observe native sidecars in `initContainers`
   with `restartPolicy: Always`, not just ordinary containers.
5. Publish the reviewed stage through normal CI/Flux. Pass applicable tests before
   publishing app images and matching charts. Observe actual OCI and Helm readiness,
   installed image digests, Pod endpoints and expected flags; publication alone is
   not deployment acceptance. Do not force an ad hoc Helm upgrade as a substitute.
6. Validate core canon with real intended identities: world access, Reader suggestions,
   Author reviews, policy readiness, atomic publication, immutable accounts, history,
   revocation and cross-world denial. Administrator overrides require reasons and
   cannot establish independent multi-human acceptance.
7. Validate relay/index delivery and fresh derived-index rebuilding; compare canonical
   content and citations to PostgreSQL. Historical and index-outage reads must retain
   authoritative results. Explicitly enable optional semantic search only after its
   model/profile/quality/readiness gates; disable rebuild-on-start after recovery.
8. Activate AI, native MCP, delegation and durable jobs through their separate
   configuration/identity gates. Preserve existing verified stages while upgrading;
   do not disable them merely to replay an old initial-install checklist.

For inference use [the proxy/legacy rollout procedure](inference.md), including
schema-10 profile pins, draining existing work, budget/credential isolation and
no paid fallback. Legacy local allowances are historical compatibility settings,
not the proxy's current local cost policy. Model smoke commands perform inference
and are not read-only discovery.

For Pomerium follow the [staged cutover](authentication.md#pomerium-cutover).
For native login follow [authentication](authentication.md) and verify actual client
consent, initialize, tools and document reads. Worldbuilder delegation additionally
requires the shared signing key only in external/MCP, exact edge identities on both
transports, unsigned/expired/wrong-audience refusal, scoped read/draft retries and
no approval/publication/private-session capability. Use [API](worldbuilder/api.md)
for its limits. A working MCP route does not establish database-backed application
health or every browser journey.

## Public connectivity

Run `python3 scripts/validation/public-endpoints.py --output /tmp/public-endpoints.json`
for credential-free public checks. The corresponding hosted workflow runs after
publication and records bounded attempts. Success is under `attempts[].ok`, not a
top-level `ok`; cluster reconciliation and authenticated functionality remain
unverified fields requiring separate evidence. The discovery check records
`advertises_stateless_mcp`. The probe sends anonymous and forged-header
resource reads to `/mcp` both without a revision and with the 2026-07-28
headers and metadata. The latter checks carry `mcp_protocol` in the report.
Require refusal on both paths and the legacy routes.

The probe also requires HTTP 403 on the [private Pomerium issuer](authentication.md#rollout-and-rollback)
at `/.pomerium/mcp` and its `register`, `authorize` and `token` paths.
If these checks fail, inspect the proxy's `issuer-private` policy and Gateway
routing. A login redirect or 401 leaves the direct issuer restriction unverified.

Several publication workflows can independently test the same public routes.
Compare the upstream run IDs and the per-path status codes before retrying builds.
The summary groups duplicate failures. The JSON keeps each attempt and identity
probe separate. If MCP discovery succeeds while OAuth issuer discovery and the
transports return 503, check the `homelab-external` Service and ready EndpointSlices
in `homelab`. The issuer route uses that backend directly. The Gateway also
calls it through the `mcp-oauth` provider and denies access on upstream errors.
Keep that policy in place during recovery.

Check the MCP version separately. A nonempty `mcp.chartVersion` in the effective
[`flux-apps` GHCR values](../helm/bootstrap/flux-apps/values-ghcr.yaml) selects an
[exact OCI tag](../helm/bootstrap/flux-apps/templates/mcp.yaml). Compare the
installed parent values, child OCI reference, Helm revision and running image
before diagnosing stalled reconciliation. The [public workflow](../.github/workflows/public-endpoints.yml)
expects the new run's version after App MCP CI/CD, even while Flux targets a
previously verified build. Verify the replacement's authentication and document
bytes before advancing the pin through GitOps. After Helm All CI/CD on the default
branch and during manual runs, the workflow checks the exact pin from the default
branch's merged GHCR values when configured. A healthy older version fails that
check. If the app probe expired before promotion, compare both workflow results
and repeat locally with `--expected-mcp-version` set to the promoted tag. Verify
authenticated access from the actual client separately.

### Check an MCP release candidate

Use the exact image tag and the full source SHA from a successful App MCP run.
With Docker, Helm and the prepared PyYAML environment, run
`bash scripts/validation/test-mcp-image.sh "$MCP_TAG" "$SOURCE_SHA"`.
The [fixture](../scripts/validation/test-mcp-image.sh) pulls the published chart,
checks its annotation and versions, renders it with the source parent’s MCP
values and checks the image label. It runs that image by digest with networking
disabled. A second container shares its loopback interface and supplies a
synthetic identity authority and document service. No cluster credentials or
storage endpoints are used.

Require a successful exit and the final confirmation for both transports.
The [probe](../scripts/validation/mcp_image_probe.py) checks discovery, refusal
of anonymous, forged-header and invalid bearer requests, the Worldbuilder
tool allowlist and exact text and binary document round trips. Require
sessionless `server/discover` on 2026-07-28 and `initialize` on both the
2025-11-25 Streamable HTTP and 2024-11-05 HTTP+SSE paths.
Keep the source SHA and both OCI digests. The fixture cannot verify signatures,
the installed mesh, real consent, S3 or production storage. Check those at
their respective release gates.

### Investigate recurring public failures

For recurring failure, compare ordinary public DNS with the currently observed WAN
address and the private Gateway before changing application or TLS configuration.
A diagnostic address override must preserve hostname/SNI and certificate verification.
It is not ordinary public-DNS or hosted-runner acceptance. Never send credentials
through a hostname/certificate mismatch. Public recovery does not establish database,
Flux or authenticated application recovery.

## Stop and rollback boundaries

Stop activation when identity, backup, schema, capacity or endpoint evidence differs
from the reviewed stage. Disable affected features through published values while
preserving data/Secrets; older enabled binaries reject newer schemas. Canon rollback
uses a reviewed compensating revision. Database restore uses a new isolated target
and independently reviewed connection cutover. Never downgrade populated schemas or
rewrite history. After destination storage writes, endpoint-only rollback is unsafe;
follow [storage reconciliation](storage.md).

External Cassandra consumers, if found, need inventory, consistent export, checksum
and restore acceptance before separately authorized retirement. Absence from this
checkout is not permission to delete data or volumes.

## Monitoring

External uses the existing Prometheus endpoint/registry. `external_ops_total` has fixed `method` labels `worldbuilder`, `worldbuilder_tools`, `worldbuilder_worker`; `state` is `call`, `success`, `error`, `denied`, `conflict`, `budget` or `invalid`. Each completed HTTP call increments `call` and one outcome. The browser route groups canon/stories/reasoning together; worker success means a valid protocol response, not necessarily a successful generated job. Job status comes from PostgreSQL diagnostics. Labels never include world/job IDs, email, prompts, citations or narrative text.

`external_processing_duration_seconds_{sum,count,bucket}` retains existing service histogram buckets. Use sum/count for mean latency; its one-second finite bucket ceiling cannot establish a useful high percentile for 20-second inference. LAN load testing should measure raw request times and world-lock contention separately. The single [Grafana dashboard source](../helm/observability/prometheus/files/worldbuilder-dashboard.json) is packaged with the Prometheus wrapper chart. It also supports manual import with an explicit datasource input. Queries select the `worldbuilder-external` scrape job and the dashboard's application namespace; empty data is not a zero-success signal.

## Opt-in Helm provisioning

Both chart options default off in normal publication. They can be rendered and verified without activating canon or contacting a cluster. Populate their selectors and identities from LAN discovery before enabling them through the existing Flux chart values flow.

The external chart's `worldbuilderMonitoring` creates a ServiceMonitor in the application's namespace, selecting this release's Service and its named `http` port. It uses `/metrics`, 30-second scrapes, a 10-second timeout, `honorLabels: false`, and bounded sample/target/label counts. Relabeling sets `job=worldbuilder-external`; metric filtering retains only Worldbuilder operation counters and duration histograms. Kubernetes service discovery supplies the namespace label. Private SQL diagnostics remain separate.

Required inputs:

| External chart value | Observation required |
| --- | --- |
| `worldbuilderMonitoring.labels` | Nonempty labels selected by the installed Prometheus `serviceMonitorSelector`; its namespace selector must also discover the external namespace |
| `worldbuilderMonitoring.scraperNamespace` | Namespace containing the actual scraper Pods |
| `worldbuilderMonitoring.scraperPodLabels` | Nonempty exact Pod labels, combined with that namespace in an ingress NetworkPolicy |
| `worldbuilderMonitoring.scraperPrincipal` | Exact authenticated mesh principal in that namespace, distinct from browser, MCP and worker identities |

The chart retains STRICT mTLS and requires network policy. It adds a narrow network ingress rule for that scraper and a DENY policy: other identities cannot access `/metrics`, and the scraper can only use `GET /metrics` on the application port. It does not introduce a workload-wide ALLOW policy. Existing mesh ALLOW/CUSTOM rules, scraper egress, service discovery RBAC and actual mTLS client capability must also permit the scrape. This change does not inject a Prometheus sidecar, distribute certificates or relax mTLS; observe and configure the installed client's mesh path through its owning chart before activation.

The Prometheus wrapper's `worldbuilderObservability.enabled` provisions a dashboard ConfigMap alongside the upstream Grafana deployment and supplies `grafana.dashboardProviders` / `grafana.dashboardsConfigMaps`. These mount the file under `/var/lib/grafana/dashboards/worldbuilder` and provision the Worldbuilder folder. The existing upstream sidecar dashboard provider remains present. UI edits to this provisioned dashboard are disabled; change the tracked JSON source.

| Prometheus wrapper value | Required configuration |
| --- | --- |
| `stack.chartVersion` | Exact reviewed installed/upgraded chart version; wildcard is refused when provisioning is enabled |
| `stack.targetNamespace` | Upstream stack/Grafana namespace; existing default remains `istio-system` |
| `worldbuilderObservability.datasourceUID` | Existing Prometheus datasource UID, 1–40 letters/digits/`_`/`-`; no endpoint or credential is stored in the dashboard |
| `worldbuilderObservability.externalNamespace` | Exact application namespace used in dashboard queries |

The chart removes import-only `__inputs` and binds panel UIDs and the namespace constant explicitly. It does not create or replace the production datasource. The default upstream chart selector remains unchanged while provisioning is off. The offline comparison uses [kube-prometheus-stack 92.3.0](https://github.com/prometheus-community/helm-charts/tree/kube-prometheus-stack-92.3.0/charts/kube-prometheus-stack), including Grafana chart 13.5.0, Grafana 13.2.3 and Prometheus 3.15.0. These are test snapshots, not installed-version observations. Compare the exact installed chart before activating; [Prometheus monitor selection](https://prometheus-operator.dev/docs/developer/getting-started/) is a separate layer from target Service selection.

### Comparing canon search with PostgreSQL

Compare the current immutable snapshot of every world, including revision
zero, with `worldbuilder-canon-v1`. An empty outbox can coexist with a
missing projection for a world created before initial events were added.
Check completeness, failures and pagination. Match world IDs, visibility,
revision, external version (revision plus one), record ID sets, kinds,
timelines and decoded record text without rounding large numbers. Repeat
the read of PostgreSQL and require stability before drawing conclusions.
Keep individual records private. A missing entry calls for [derived index
recovery](worldbuilder/api.md#atomic-publication-and-events). Never edit
canon or reset a delivered event to correct an index.

## Durable diagnostics

Run `psql -X -v ON_ERROR_STOP=1 -f sql/worldbuilder/ops_dashboard_queries.pgsql`
through the verified operator connection. It uses a read-only transaction and a
five-second statement timeout, exposing aggregate backlog, leases, reservations,
governance and saved-turn counts without prompts, emails or world names. Do not
broaden MCP/processor grants for dashboard access.

Growing outbox age calls for relay/broker acknowledgement checks. Expired jobs need
claim/ledger inspection before replay; uncertain attempts are not refunded. Separate
expected authentication probes and stale-revision conflicts from service errors.
Index failure must preserve canonical reads. Measure actual request latency and
world-lock contention; the existing one-second finite histogram ceiling cannot
prove useful inference tail latency.

Prometheus persistence and historical recovery are separate from successful scrape
or dashboard provisioning. See [recovery](recovery.md) and [testing](testing.md).
