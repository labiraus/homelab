# Repository operating policy

## Scope and precedence

Apply the most specific directory-level `AGENTS.md`, then this root policy.
[Documentation](docs/README.md) is reference context, not additional authorization.
Discover applicable instruction files with `rg --files --hidden -g AGENTS.md`.

## Working rules

- Worldbuilder is the application target; Labiraus MCP remains a first-class integration. Read [architecture](docs/architecture.md), the relevant topic guide and [status](docs/status.md). Inspect actual code before acting on illustrative architecture; no Cassandra removal is authorized by its absence here.
- Before frontend changes, read [experience and journeys](docs/worldbuilder/experience.md) and `apps/ui/AGENTS.md`. Preserve stable result IDs, original scope and actual persistence/authority boundaries.
- Prefer small changes and repo-native workflows. Discover paths with `rg --files` and read its output before selecting files, templates or workflows.
- When evaluating deployment, use Labiraus MCP alongside local `psql`, Flux/Helm and app logs. Discover Flux namespaces separately from workloads; app HelmReleases live in `flux-system` and target `homelab`.
- Read [operations](docs/operations.md) before deployment diagnosis. Publication/source labels/digests do not establish signing, reconciliation or authenticated functionality. Public reports use `attempts[].ok`; substantiate cluster/authenticated claims separately.
- A bare CRI image ID can identify an OCI configuration. Verify the raw index and serving platform manifest against the pinned publication before comparing the configuration digest. Never substitute tag or source-label equality.
- Match deployed UI bytes to the verified image digest. Local Vite chunk names can differ for the same source. Keep deployed-asset fixtures separate from authenticated acceptance. See [testing](docs/testing.md).
- For recurring public failures, compare current DNS, observed WAN and private Gateway before changing app/TLS configuration. Address overrides retain hostname/SNI and verified TLS; they are not public-DNS acceptance.
- A GitHub 503 while fetching public CRDs and a Gateway 503 during public validation have different owners. Match the failing step, URL and per-route results before retrying. Keep public auth checks strict.
- Disposable SeaweedFS tests must observe registered writable volume capacity as well as S3 readiness before the first write. A successful bucket listing can precede the volume heartbeat; never hide an uncertain write by retrying it.
- During [Longhorn engine upgrades](docs/recovery.md#longhorn-and-nats-release-recovery), verify backup coverage and both running replicas at each minor step. The volume can report the new image before the engine repopulates its replica map. Wait for two read-write members before proceeding.
- Before storage work, read [storage](docs/storage.md), including chronology, reference coverage and uncertain-copy rules. SeaweedFS is the private target on `svartalfheim`; MinIO automation/data remain migration/rollback sources. Preserve source data until separately authorized retirement.
- Keep browser document delivery authenticated through `mcp.labiraus.com`. S3 remains private; SeaweedFS master/filer/volume and S3 gRPC remain loopback-only.
- Before switching to an old Minecraft profile, check its local data and the private S3 offload manifest; restore and verify offloaded profiles first. Never treat a missing archived profile as authorization to create a fresh world. See `docs/minecraft.md`.
- Before host/SSH recovery, read [infrastructure](docs/infrastructure.md) and [recovery](docs/recovery.md). `yggdrasil` is a physical Chromebook, not a Raspberry Pi or Proxmox VM. Ping/TCP without SSH banner is not userspace health. Check certificate validity and available console/key access first; SSH CA loss is not a Kubernetes PKI reset or VM rebuild.
- For periodic Proxmox link loss, correlate kernel carrier changes with `net-watchdog` and verify the deployed script. Probe the gateway through the routed bridge before resetting a physical port. See [network instability](runbooks/troubleshooting.md#network-instability).
- Before kubeadm changes, compare the live manifests and run a patched dry run with the [control-plane patches](docs/infrastructure.md#control-plane-upgrades). Pass the target version explicitly to deferred addon phases. Recheck CoreDNS placement, both leader leases and per-node kube-proxy images. An offline worker can stall the DaemonSet rollout even after kubeadm reports success.
- Record new durable physical-host setup facts in [infrastructure](docs/infrastructure.md). Verify effective trust paths and authorized-key symlinks, staged certificate authentication and changed host-key identity before replacing trust. Keep private keys/passphrases/rollback material local-only.
- For PostgreSQL troubleshooting prefer `make postgres` or local `psql` using refreshed ignored devcontainer settings. Check `git ls-files -- .devcontainer/.env` first. If tracked despite `.gitignore`, refresh in a private temporary directory and use local `psql` through the Service forward. Fall back to database-pod execution only if local transport is unavailable or explicitly requested.
- A Terminating database Pod's displayed readiness is stale evidence; inspect ready Service endpoints and actual storage state. NotReady or SSH timeout alone is insufficient to fence a writer. Verify power-off/fencing before forced relocation; follow `docs/recovery.md`.
- Keep generated PostgreSQL credentials out of the checkout. `make postgres` uses session credentials, and `make refresh-postgres-env` writes a [private Bash cache](docs/secrets.md#generated-local-secrets).
- Before disposable database/controller/storage work, read [testing](docs/testing.md) and its transport/ownership safeguards. Never redirect offline fixtures to production. Passing skipped/preflight checks is not integration acceptance.
- CNPG 1.30 changed the conflicting-bootstrap webhook message. The backup fixture must require a failed request identifying `spec.bootstrap` and the tested conflict, then separately prove webhook outage refusal and recovery.
- In CNPG-I restore tests, require a nonzero full-recovery exit and an explicit S3 credential error in that same Pod. The plugin sidecar can report the denial and then exit cleanly.
- Isolated CNPG restores under Cilium may need explicit `kube-apiserver` entity egress; an API-address `ipBlock` alone can still time out. Keep restore isolation and use the scoped procedure in `docs/recovery.md`.
- When evolving canon, update backup seed and physical restore table inventory alongside the API harness; preserve full-table/security checksums and restored ledger/sequence checks.
- Use fail-fast dependent recovery commands (`set -euo pipefail`) or inspect each step separately. Use the prepared Python environment for PyYAML/boto3 scripts.
- Never commit real secrets, kubeconfig, private keys, local environment files or private fixture artifacts.

## Changes and documentation

- Update the canonical topic when behavior/config/layout changes; keep component READMEs local. [Status](docs/status.md) owns dated evidence and remaining work, [architecture](docs/architecture.md) owns navigation, and [troubleshooting](runbooks/troubleshooting.md) owns operator symptoms.
- Replace stale guidance in place. Keep historical narrative in Git history; do not append corrections above obsolete instructions or create parallel status/memory files.
- Distinguish source, fixture, publication and deployed evidence. Neither an old failure nor a prior success establishes current health; desired restore manifests are not completed restores.
- Record recurring lessons and corrected repository assumptions in the nearest relevant `AGENTS.md`, with detailed procedures in the topic guide. Preserve all safeguards when relocating instructions.
- On case-insensitive workspaces, record case-only renames through an intermediate filename with Git; writing lowercase then deleting the old spelling can delete the same file. Verify exact path case in links.
- Read exact current anchors before patches; avoid placeholders, duplicate headings and no-op updates. Wait for background generators/formatters before editing output. Normalize only touched CRLF lines.
- Before installing devcontainer tools, check existing features (Terraform includes TFLint). Use pinned official downloads with architecture-specific checksum verification and validate the complete feature-enabled build. Keep distro-managed pipx dependencies under apt; pip upgrades can fail on Debian packages without RECORD files. The Trixie base requires `moby: false` for Docker-outside-of-Docker. Check the base image's `GOTOOLCHAIN` setting when modules require a newer Go patch.
- For directly invoked CI scripts, check for `100755` with `git ls-files --stage` before committing and `git ls-tree HEAD` afterwards. Windows-backed file modes can differ and a path-limited commit may omit a staged mode change. Commit the reviewed index and use an explicit interpreter in CI as well.
