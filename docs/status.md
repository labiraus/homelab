# Status and evidence

**28 December 2026 · Worldbuilder release.** The UI runs `2f6ba0c`.
The API and orchestrator run `8882c76` on schema 11. Authors can resume
unfinished fields after reload, compare versions and manage their private
copies [with uploads off](worldbuilder/experience.md#private-version-sync).
Keeping a version on the server still requires explicit consent.
The live search index matches all 13 worlds and 37 published records.
Next, [verify recovery on real devices](#work-that-can-proceed-without-cluster-access)
and check the deployed journeys with separate accounts.

**Services verified on 28 December.** All 40 HelmReleases reconciled, all eight
app services have ready endpoints and the 18 public checks passed. A local
Qwen chat request passed through the gateway. Pomerium handles Google login
and native MCP OAuth with PostgreSQL storage. Google sign-in succeeded on
27 December. Each native client needs [fresh registration and consent](authentication.md#rollout-and-rollback).

**Recovery verified on 28 December.** [Isolated PostgreSQL restores](recovery.md#comparing-a-physical-postgresql-16-restore)
matched all 48 original tables before the upgrade and all 49 tables after
migration 011. All 16 attached Longhorn 1.13.1 volumes have two writable
replicas. Monitoring and the GPU model cache now use persistent storage.
Cilium runs 1.19.12. The control plane and four active workers run Kubernetes
and kube-proxy 1.35.12. CoreDNS 1.13.1 runs on two workers. `midgard` remains
offline and cordoned. [Release acceptance](#restore-service-and-verify-the-release)
still needs a real MCP client session and separate human accounts.

**Proposed release milestone** — Demonstrate that two people can propose,
review and publish a change in Worldbuilder and read
the resulting revision through both the browser and a native Labiraus MCP client.

## Current source

The [original milestones](https://github.com/labiraus/homelab/blob/61098a84b89056c6ab37959bc5b3e8942a4e31bd/docs/worldbuilder/02-WORLDBUILDER-MIGRATION.md#milestones-and-gates)
explain the scope. The [current decisions](worldbuilder/decisions.md), [API](worldbuilder/api.md)
and [six journeys](worldbuilder/experience.md#behavioral-acceptance-journeys) govern acceptance.
The [ledger](#retained-acceptance-ledger) dates each observation. A successful fixture,
a published artifact and a working deployment answer different questions.

| Plan | What exists | What remains open |
| --- | --- | --- |
| M0–1 · Inventory and PostgreSQL | The existing services use [migrations 001–011 and dedicated roles](../sql/worldbuilder/README.md). Both schema 10 and 11 passed isolated production backup restore checks. | Inventory any external Cassandra consumers before considering retirement. |
| M2–3 · Canon and governance | [Typed records](../apps/external/worldbuilder/domain.go), exact fictional time, calendars, reviewed snapshot branches and immutable accounts. [Publication](../apps/external/worldbuilder/store.go) validates and commits the revision, projection, audit and outbox atomically. | Exercise the current Author/Reader and Administrator policy with distinct people. Older operator self-review predates this policy. |
| M4 · Workspace and editor | Manual editing, history, [draft previews](worldbuilder/api.md#draft-comparison), review and search work without AI. Shared threads retain final answers. [Device storage](worldbuilder/experience.md#device-lifecycle) retains working edits, graph selections and proposal receipts. Private sync for kept versions is deployed. | Check real phones, account switching and revocation. Temporary results still need a saved conversation for recovery. |
| M5 · Reasoning, retrieval and MCP | [Five reasoning workflows](../apps/processor/src/worldbuilder.ts), lexical canon reads, [index reconstruction](testing.md#canon-index-fixture) and signed [MCP delegation](worldbuilder/api.md#scoped-mcp-delegation) for reads and drafts. The [Go SDK](mcp.md#protocol-and-discovery) serves MCP 2026-07-28 alongside the earlier protocols. | Verify native consent and scoped calls with the actual client, full reconstruction from a recovered production snapshot and human-scored model quality. Canon semantic ranking and the independent inference proxy are opt-in. |
| M6–7 · Stories and outcomes | Private pinned sessions, versioned turns and [durable jobs](worldbuilder/api.md#durable-creative-generations). [Browser tests](../apps/ui/browser/worldbuilder.spec.js) cover resume, reconciliation, two independent approvals, publication and scoped search, plus branch origin. | Repeat with actual users and model output. Verify long-running continuity, privacy and the published outcome in the recovered deployment. |
| M8 · Recovery and cutover | Restore, mesh, monitoring and [versioned storage migration](storage.md) have disposable tests and an isolated recovery of the 28 December production backup. Application and backup defaults retain MinIO. | Production resilience, SeaweedFS cutover and off-host recovery remain open. Source data and rollback paths stay intact. |

Application modules and CI use Go 1.27.3. Node images use 26.12.1. The inference
JSON Schema v6 and optional Pub/Sub v2 migrations have consistent module graphs.

## Outstanding work

### Work that can proceed without cluster access

| Journey | Implemented and tested locally | Remaining limit |
| --- | --- | --- |
| 1 and 4 · Ask and explore | [Focused relationship answers](worldbuilder/api.md#scoped-connection-traversal) work beyond the 500-record overview. Users can filter by direction, predicate and entity type, inspect evidence, return from Explore or keep a view on the device. | English cues and the first four citations suggest the focus. Active and passive English questions covering five verbs offer a filter for a unique match. Ambiguous choices and other predicates stay manual. |
| 3 · Propose a consequential change | [Preview consequences](worldbuilder/api.md#draft-comparison) shows changed fields, linked records, stale revisions, rule violations and edits outside the requested scope before saving. Saving with a complete preview open in the conversation checks the saved diff against it. | Links flag records worth checking. They cannot establish unwritten narrative consequences. |
| 2 and 6 · Create and recover | On a saved result, users who enable offline writing can resume unfinished forms, compare edits, keep versions, [transfer one draft](worldbuilder/experience.md#moving-a-draft-between-devices), restore working edits and follow a synced proposal receipt. Lost acknowledgements reuse the original ID and payload. | Device copies are account-bound. Dismissing the receipt removes its link. Opt-in sync covers kept versions only. |
| 5 · Play and propose outcomes | Private versioned sessions, reconciliation and independent review have API browser coverage. | Real model continuity, multi-user privacy and production acceptance remain open. |

**Next product work**

1. **Verify recovery on Android.** Restore a working copy, a kept version
   and a filtered graph after restart. Interrupt a save, reconnect and verify one proposal and no
   repeated inference. Check install, window size, account switching, keyboard,
   dictation, TalkBack and service-worker updates with unsaved writing. Follow with iOS.
2. **Test a transfer between real devices.** Open the same saved answer on
   two devices. Compare private versions with uploads off. Copy just one
   version, check its exact dates and verify that
   neither private play nor a delivery request moved with it. Enable private
   sync on both devices. Keep competing edits, remove a server version and
   reconnect the other device. Check it stays deleted. Revoke membership
   and verify the server refuses reads, writes and proposal saves. Downloaded
   files remain personal copies.
3. **Score real questions.** Use the [private Ashfall worksheet](../evals/worldbuilder/README.md#prepare-and-summarize-a-private-review)
   to compare what the model cites with the graph's published relationships.
   Track incorrect filter suggestions separately from manual selection.
   Include reversed directions, unfamiliar labels and truncated context.

### Restore service and verify the release

1. **Monitor the recovered hosts.** Check [node 2's watchdog](../runbooks/troubleshooting.md#network-instability)
   and node 3's memory and temperatures under GPU load. The cause of node 3's
   delayed return is unknown. Have console access for the next [rolling restart](recovery.md#rolling-proxmox-restarts).
   Leave `midgard` cordoned and outside maintenance. Investigate the earlier
   [control-plane outage](recovery.md#physical-control-plane-recovery).
2. **Keep backups recoverable.** The [plugin rehearsal](testing.md#what-the-drill-proves)
   passed. Schedule the [Barman Cloud migration](https://cloudnative-pg.io/plugin-barman-cloud/docs/migration/)
   and its single-writer restart before CNPG 1.32. Repeat the
   [physical comparison](recovery.md#comparing-a-physical-postgresql-16-restore)
   against the new archive. Keep the [writer fencing rule](recovery.md#database-pod-stranded-on-an-unavailable-worker)
   for any forced relocation.
3. **Verify monitoring and storage recovery.** Rehearse isolated restores of the
   three [monitoring claims](recovery.md#migrating-a-running-monitoring-stack).
   Verify retained samples over ten days and recover scrape coverage while keeping
   loopback listeners private. Extend the [isolated Redis restore](recovery.md#longhorn-and-nats-release-recovery)
   to populated datasets. Preserve the [worker exclusion](recovery.md#node-local-cni-and-longhorn-recovery)
   for single-path Longhorn disks.
4. **Verify native consent and tools.** [Reconnect each client](authentication.md#rollout-and-rollback)
   and check refusal of prior tokens, cross-account access, logout and
   revocation. Verify an authorized same-origin browser write and session
   persistence through a proxy replacement.
   The [GHCR overlay](../helm/bootstrap/flux-apps/values-ghcr.yaml)
   pins a release that passed [isolated checks](operations.md#check-an-mcp-release-candidate)
   and public discovery. Keep that pin until another candidate passes. With
   the actual client, test native consent and check the negotiated revision.
   Exercise `server/discover` and `subscriptions/listen` on 2026-07-28 and
   `initialize` for earlier clients. Verify tool listing, document reads and
   scoped draft retries on both transports. Keep approval, publication and
   private stories inaccessible to MCP.
5. **Run one deployed story end to end.** Verify [outside-domain sign-in](authentication.md#google-configuration)
   and unregistered refusal. Use distinct Reader, Author and Administrator accounts.
   Start with a Reader suggestion and independent review without AI. Check refusal
   after a stale revision or revoked access. Take a private story outcome through
   review to one searchable revision. Check original story privacy and pins,
   branch origin, browser and MCP citations, and index reconstruction from PostgreSQL.

### Follow-up acceptance and separate rollouts

| Area | Evidence still needed |
| --- | --- |
| Product | Once authenticated service and the local model are available, [score real answers and stories](../evals/worldbuilder/README.md) for support, uncertainty and continuity. Can the model distinguish Aldric’s reported burial from the succession vote and explain why both merit review? Measure deployed response times and lock contention at realistic concurrency. |
| Operations | Check certificate rotation and sustained backup success. Establish trusted kubelet serving certificates for the resource Metrics API. Deploy and test Velero recovery. Exercise power-loss recovery. Establish ownership before cleaning up old recovery clones or PVCs. |
| Inference and search | Test the [local proxy](inference.md), model rollback and alerts. Verify a warm restart with the proxy enabled. Its local profile has no monetary or daily quota. Verify semantic route, model profile, index rebuild and real corpus quality separately from document embeddings. Keep paid routing off pending AWS access, allowance, EU pricing, certificate renewal/revocation, ledger recovery and both model suites under the shared $100 UTC-month cap. Never fall back to paid inference. |
| Storage and Minecraft | Resolve power and memory limits on `svartalfheim` before bulk writes. Restore and verify the selected profile before switching worlds. One [reconstruction](#minecraft-storage-offload-attempt) passed. Preserve the damaged archive. For [SeaweedFS 4.51](storage.md#ordered-migration-gates), freeze writers and expiry throughout final reference export, all-version copy and map verification. Prove historical reads, coordinated Flux cutover, new target-backed restores and off-host metadata and volume backups. There is no live tail sync. |
| Documents and legacy systems | Preserve authenticated document delivery and verify retrieval with the private gold set. Check [reviewed document import](documents.md#proposing-a-source-from-a-document) with a real private document and separate accounts. PDF/OCR and Office extraction are later extensions. Any external Cassandra retirement requires verified export, restore and separate authorization. |

## Retained acceptance ledger

Entries distinguish log review, local checks and live observations. Publication
evidence covers only the indicated artifacts and revisions.

| Observation | Evidence and boundary |
| --- | --- |
| 28 Dec 2026 active cluster | [Worker maintenance](infrastructure.md#staging-the-next-worker-maintenance-window) completed under eviction budgets. All five active hosts run 1.35.12 with holds restored, current leases and no pending APT upgrades or reboot requests. CoreDNS 1.13.1 retained worker affinity. Verified kube-proxy 1.35.12 images, local health and Kubernetes Service TLS on each active node. Both leader leases renewed. The excluded host still counts against DaemonSet availability. Four Proxmox votes. All 40 HelmReleases reconciled without suspension. [Public CI](https://github.com/labiraus/homelab/actions/runs/52349910377) passed during the rollout. All 18 local public checks, the Qwen request and the exact 13-world index comparison passed after the addons. Prometheus had 30 working targets and the same 11 unreachable targets listed below. |
| 28 Dec 2026 writer maintenance | Stopped database clients and verified no remaining application sessions before hibernation. Observed missing login endpoints from 17:33:24 to 17:39:17 UTC. All eight services had endpoints again by 17:40:12. The writer resumed on the original claim on `jotunheim`. Before reopening clients, local TLS SQL matched all 49 table fingerprints and security inventories. Verified Pomerium connections, restored replica counts and resumed KEDA. At 17:43:34 UTC the new writer logged a successful WAL archive. SQL showed 271 archived segments and zero failures. Redis returned on the original empty dataset. JetStream metadata, four streams and three consumers were current. |
| 28 Dec 2026 storage checks | The [read-only check](../scripts/validation/longhorn_replicas.py) detected live rebuilds and verified 16 attached volumes after recovery. The retained Prometheus history claim stayed offline. The four recovery databases returned on their original claims. NFS client and `dm_crypt` checks passed on all four workers. All 31 validation tests passed, including refusal of missing, rebuilding or misplaced replicas. |
| 28 Dec 2026 monitoring migration | [Home overlay](https://github.com/labiraus/homelab/actions/runs/52342311205) and stack 96.11.1 reconciled after clearing a retained Grafana rolling-update field. Verified the staged claim UIDs, volume handles and root mounts on replacement Pods. Matched 18 Prometheus files (743 MiB), 556 Grafana files and two Alertmanager state files by SHA-256. Grafana SQLite integrity and service health passed. Alertmanager had zero silences. Prometheus replayed its WAL and matched four pre-move target counts and sums spanning 17 hours. The gap between scrapes was 17:11:16–17:18:29 UTC (about 434 seconds). Ten days is the configured retention. |
| 28 Dec 2026 served release | Verified chart and image digests through Flux, Helm and serving Pods for [external](https://github.com/labiraus/homelab/actions/runs/52341056227), [orchestrator](https://github.com/labiraus/homelab/actions/runs/52341056222) and [UI](https://github.com/labiraus/homelab/actions/runs/52342726316). All 22 served files matched the image. The 54 simulated workspace cases passed against those bytes. The extracted UI also passed four browser journeys with disposable PostgreSQL and the real API plus the database and relay suite. Production sign-in and multi-account behavior remain separate checks. |
| 28 Dec 2026 editor checks | 131 unit tests, 54 workspace and 12 PWA cases passed for `2f6ba0c`. A simulated 390 px browser restored an unfinished attribute after reload and required explicit apply. The four disposable PostgreSQL/API browser journeys passed, including comparison without sending local edits, restoration and deletion with uploads off and separate-account isolation. No physical phone or production user session participated. |
| 28 Dec 2026 GPU cache | [Chart publication](https://github.com/labiraus/homelab/actions/runs/52341056558) passed after the synthetic storage and controller checks. Copied and matched 17 files (2.6 GiB) to the retained 10 GiB claim. Verified the original claim UID and volume on the replacement Pod, a 16.41 s weight load and the expected Qwen reply through the AI gateway. |
| 28 Dec 2026 release | [API](https://github.com/labiraus/homelab/actions/runs/52318446114), [orchestrator](https://github.com/labiraus/homelab/actions/runs/52318446157) and [UI](https://github.com/labiraus/homelab/actions/runs/52318446298) from `5beab8c` passed CI. Verified GHCR source labels and digests through Flux, Helm and serving Pods. All 22 UI files matched the image. All 54 workspace cases passed using the served files and simulated APIs. The identical assets passed four Chromium flows against the disposable API and PostgreSQL, including private sync, and the full database and relay suite. Local public validation passed all 18 checks. [Hosted public validation](https://github.com/labiraus/homelab/actions/runs/52322251445) passed. No production user journey was exercised. |
| 28 Dec 2026 activation | Verified compatible backend releases on schema 10. Applied 011 and dedicated grants atomically as the independent owner by local socket inside the writer Pod. No privileged network login was available. Local TLS psql verified unchanged original content and the rehearsed permissions. External reads 23 tables, relay four. The owner remains NOLOGIN. Both outboxes were empty. One historical uncertain job and an expired reservation remain untouched. Fresh base backup `20261228T150510` completed. |
| 28 Dec 2026 post-upgrade restore | Rejected one comparison because the Pomerium lease changed. Repeated source samples matched around `2/AB00CB68`. Restored `20261228T150510` to that exclusive WAL target and compared every table, including empty ones. All 19 shared, 23 Worldbuilder and seven Pomerium digests and security inventories matched. Verified expected runtime refusals. Pomerium’s sequence moved from 396 to 427 on WAL replay, with unchanged definition, highest stored version 396 and next allocation 428 on the isolated clone. Confirmed hibernation, volume detach and removal of the rehearsal namespace and disk. The production writer retained its original UID with zero restarts. All 12 attached volumes were healthy and all eight app Services had ready endpoints. |
| 28 Dec 2026 search recovery | One world from 11 October was still at revision zero and had no index event. It predates `ef1e9fc`. Projected only that missing immutable snapshot using the released Go projection and strict external version 1. PostgreSQL and OpenSearch now match on all 13 worlds and 37 records, including full record text, visibility, exact revision and external version. Startup rebuilding stayed off. |
| 28 Dec 2026 JetStream recovery | Read and verified all 1,935 logical blocks from the three Longhorn NATS backups. A simultaneous start left a generation consumer follower behind. In two fresh network-isolated trials, started the two newest snapshots first and joined the third after 15 seconds. The deployed NATS 2.15.4 image recovered metadata, four streams, three durable consumers and 30,501 messages (10,709,146 bytes). All elected leaders reported both followers current. Configuration, sequence ranges, message counts, delivery and acknowledgement positions matched live observations. Removed both isolated working data and extracted copies. No live writes or provider replay. |
| 28 Dec 2026 embeddings recovery | Restored Longhorn backup `backup-6c0060c185ea464d` to a new 5 GiB claim. The ONNX SHA-256 matched the deployed model blob. With networking denied and a read-only cache, the deployed image returned eight normalized 1,024-dimensional vectors. Identical inputs agreed. Removed the isolated resources and verified the source and backup. This checks offline recovery, not search quality. |
| 28 Dec 2026 runtime verification | The deployed MCP Pod reported a bare configuration ID. The [release checker](operations.md#read-only-discovery) verified the published index, selected Linux amd64 manifest and configuration for `7bedba0`, and matched the chart, Flux revision, Helm history and serving Pod. All 26 validation tests passed, including altered descriptor, platform ambiguity and wrong-ID refusals. |
| 28 Dec 2026 schema rehearsal | An isolated restore from `20261228T030000` stopped before `2/A404D3B8`. Both source samples and all 48 restored table digests matched. Catalog and access checks passed. Pomerium’s sequence advanced from 360 to 391, with unchanged definition, maximum referenced version 360 and next allocation 392 on the clone. Applied 011 and grants as the independent owner. Original content was preserved and a rerun gave identical fingerprints across 49 tables. Hibernated the clone, verified detach and removed the owned namespace and volume. The production writer retained its UID. |
| 28 Dec 2026 document storage | The upgraded clone's [reference export](storage.md#ordered-migration-gates) covered 3,102 rows in 26 tables. All 117 version references existed in MinIO. Ordered listings agreed around reads of all 119 versions (618,958 bytes, 114 literal-null versions, no delete markers). Verified metadata, byte ranges on 106 nonempty versions and full reads with 107 distinct SHA-256 values. Writers were active. No destination map or cutover. |
| 28 Dec 2026 Barman handover | On disposable kind, PostgreSQL 16.15 on CNPG 1.30.2 took a native base, restarted with Barman Cloud 0.16.0 and backed up to the same private fixture archive. Removed the source database and claims. Wrong credentials blocked recovery. Latest restored from `20261228T144431` and named PITR replayed from the older `20261228T144243`. Both passed full checks on 23 populated Worldbuilder tables, auth, privileges, immutable data and sequences. Teardown passed. Production still uses built-in backups. |
| 28 Dec 2026 consent checks | The isolated Pomerium browser fixture passed login, restart, MCP consent, token rotation, revocation and logout against its own PostgreSQL. The configured native production client had no session. |
| 28 Dec 2026 private sync | Local Go tests and disposable PostgreSQL 16.15 passed migration 011 reruns, populated upgrade, downgrade refusal and logical recovery of 23 Worldbuilder tables plus auth. The build, 130 UI tests, 54 workspace and 12 PWA cases passed. Real API Chromium kept separate edits from two browser contexts, checked another account and verified deletion after reload. API tests covered retry, conflicts, exact time and refusal after membership removal. Real phones and distinct human sessions remain unverified. |
| 28 Dec 2026 document proposal | The production UI build, 129 component tests, 54 workspace cases, 12 PWA cases and disposable API browser suite passed. At 320px tested keyboard selection, access denial, oversize and HTML refusal, altered text and explicit saving. With synthetic document bytes and real disposable PostgreSQL, verified the proposed passage and digest, exclusion of the private note and key, two independent approvals and a published source at revision 2. |
| 28 Dec 2026 legacy inventory | Found no Cassandra references in applications, Helm or Ansible. No matching names, container images or environment variable names were found among the checked Kubernetes controllers and Services. External consumers remain unknown. No data or deployment was removed. |
| 28 Dec 2026 working draft recovery | The production UI build, 129 component tests, 53 workspace browser cases, 12 PWA cases and disposable PostgreSQL/API browser suite passed locally. At 390px, Chromium restored unkept edits and the proposal reason by keyboard, retained two explicit versions and recovered a lost acknowledgement with one proposal and no repeated inference. Separate account, exact date, stale deletion, quota and full backup checks passed. Real devices and live sign-in are separate gates. |
| 28 Dec 2026 Redis recovery | Restored Longhorn backup `backup-06c9743ba3764471` into a new 8 GiB claim. An isolated Pod using the production Redis image checked the RDB and multipart AOF and replayed a scratch copy with truncated-log acceptance disabled. Redis answered PING on a Unix socket and reported **zero keys**. Verified removal of the temporary namespace, class, claim, PV and volume and rechecked the original volume and backup. |
| 28 Dec 2026 host observations | Four Proxmox votes. Node 2's active timer uses the tracked watchdog script. No reset logged this boot, one carrier-down count and three successful gateway probes over `vmbr0`. During two local Qwen gateway calls node 3 had at least 1,266 MiB available and peaked at 52°C package temperature. The guest GPU reached 49°C, 14% utilization and 7,262 MiB used. Short samples cannot explain the delayed boot. |
| 28 Dec 2026 monitoring | All eight app proxies presented the expected service-account identities. Six workloads have STRICT peer policies. The ingress certificate was Ready and expires 10 March 2027. Prometheus had CPU and memory series for 180 containers, five node exporters and samples at 12h but none at 24h. Its earliest sample was 27 December 20:19 UTC. Before migration, the three monitoring stores used `emptyDir`. At 14:51 UTC, 30 targets were up. Scheduler, controller, etcd and five kube-proxy metric listeners were bound to loopback. Three kubelet timeouts were confined to the excluded worker. The 4h ingest rate was 3,879 samples/s. Prometheus had 404 MB of blocks, 384 MB of WAL and 100 MB of head chunks. Stack 96.11.1 selects `release=prometheus` across namespaces with Grafana UID `prometheus`. Its scraper lacks an Istio sidecar. No Worldbuilder target, resource Metrics API, Velero CRDs or Barman plugin CRDs were present. |
| 28 Dec 2026 archive health | The daily CNPG backups on 27 and 28 December completed after failures on 23–26 December. Read-only SQL through the verified writer endpoint showed 228 archived WAL segments, zero failures in the current statistics and a last success at 14:18 UTC. No matching write or archive failures appeared in the preceding hour of primary logs. |
| 28 Dec 2026 controller checks | At 13:59 UTC all active Pods were ready. Controllers that lost API access recovered, including all three CSI provisioners. Prometheus scraped kube-state-metrics successfully and reported five Ready nodes from an 11-second-old sample. The production PostgreSQL Pod kept its UID and zero restarts. After the engine checks, Pomerium recorded consecutive versions 224 through 268 with no missing change records for those current rows. Native client consent remains unverified. |
| 28 Dec 2026 control plane | Validated a fresh 153 MB etcd snapshot. Upgraded `yggdrasil` to 1.35.12 and etcd to 3.6.6. The kubelet restart recreated the static Pods. The API restarted once after the initial Service IP and port check timed out. Readiness, both leader leases, five active node leases, all 40 HelmReleases and 18 public checks subsequently passed. The local Qwen gateway returned a nonempty answer. The control-plane stage deferred both addons and all worker drains to a separate window. |
| 28 Dec 2026 networking | The Cilium preflight DaemonSet passed on five active hosts and the policy validator passed. Helm revision 3 deployed 1.19.12 with the existing CA and Hubble credentials. Both operators ran on workers. Verified the agent and Envoy images, five successful agent health checks and all 18 public checks. The Chromebook cleared transient disk pressure after image cleanup. |
| 28 Dec 2026 Longhorn | All 12 attached V1 engines progressed through 1.12.2 to 1.13.1. Verified 24 read-write replicas and all three NATS members. Retained the detached `prometheus-history` volume. Full backups of the eleven attached volumes outside the production database covered 5,266 logical blocks in 2,122 stored blocks on private MinIO. Read back, decompressed and checked each block against its manifest. Redis, the embeddings cache and all three NATS volumes passed separate application rehearsals. The two search and four older recovery volumes still need checks. |
| 28 Dec 2026 Kubernetes patch | Verified an etcd snapshot, upgraded the API from 1.34.4 to 1.34.13 and renewed the kubeadm certificates. Restored worker-only CoreDNS placement and verified the four patches in a dry run. All five active nodes reported Ready with 1.34.13 kubelet and kube-proxy, three held packages and clean package audits. Verified etcd, 40 ready HelmReleases, eight app endpoints and 18 public checks. Left `midgard` cordoned. |
| 28 Dec 2026 database storage | Upgraded the original `app-db-1` volume live from 1.11.1 through 1.12.2 to 1.13.1. Verified two read-write replicas after each step. The writer stayed running. Only the Pomerium leases table changed in the final comparison. Verified the same lease renewed with a later expiry. |
| 28 Dec 2026 PostgreSQL recovery | Restored CNPG backup `20261228T030000` through archived WAL to the exclusive target `2/8F01F3E0` (13:03 UTC) in an isolated namespace. Source samples bracketing the target agreed. All 19 shared, 22 Worldbuilder and 7 Pomerium table digests matched, along with catalog and privilege checks. Verified ledger protections and runtime denials. The Pomerium change sequence advanced from 223 to 255 on replay. Its definition matched, the highest stored version was 223 and the clone allocated 256. Removed only the new rehearsal and verified its volume was gone. |
| 27 Dec 2026 host maintenance | Patched and verified all 11 systems in scope, excluding `midgard`. Each had a new boot ID, the expected kernel, a clean package audit, zero failed units and no reboot flag. All four Proxmox hosts ran PVE Manager 9.3.1 and `7.0.14-36-pve` with four votes. All five guests booted on QEMU 11.1.3-7 and `6.8.0-163-generic` and answered agent pings. Minecraft passed its health and RCON checks. Kubernetes packages remain held. |
| 27 Dec 2026 physical hosts | Verified a root-only pre-reboot etcd snapshot on `yggdrasil`. The API and etcd passed on `7.0.0-56-generic`. On `svartalfheim` (`6.18.65+rpt-rpi-v8`) the private S3 socket failed before the wired address arrived. Deployed [FreeBind](storage.md) on the same private listener and verified both authenticated backup listings. [Storage acceptance](https://github.com/labiraus/homelab/actions/runs/52170396079) passed. A second cold boot remains untested. |
| 27 Dec 2026 node 3 | VM 3103 shut down cleanly at 21:31 UTC. The previous host journal ended during shutdown at 21:32. The operator rebooted the host and VM 3103 started automatically at 22:05. Verified [all five PCI bindings](infrastructure.md#physical-host-setup-facts) and restored the balanced host profile with the powersave governor and turbo off. `helheim` reported the RTX 2070 with NVIDIA 580.196.07. The worker returned to service with a fresh lease, Cilium ready and one allocatable GPU. |
| 27 Dec 2026 GPU chat | The [vLLM cache](inference.md#local-model-experiments) was an `emptyDir`. The container started at 22:07:45 UTC and became ready at 22:21:09 without restarting. The [gateway smoke test](inference.md#runtime-smoke-test) received a nonempty Qwen2.5 3B AWQ response and removed its Job. The host reported 57°C and 1.3 GiB of available memory immediately after testing. |
| 27 Dec 2026 service recovery | CNPG resumed the cleanly hibernated writer on `niflheim` with the original volume. Verified its ready endpoint, SQL roles and Pomerium TLS sessions. PostgreSQL and CNPG confirmed fresh WAL archiving through 22:21 UTC. Removed live hostname overrides absent from the installed UI, external and orchestrator charts. All 18 public checks and the Google redirects passed again. All eight deployments had ready endpoints. Four existing recovery databases resumed on their own claims and four JetStream streams had no lag. The next day’s isolated comparison is recorded above. |
| 27 Dec 2026 node 2 | Before maintenance, kernel logs showed Intel hardware unit hangs and the watchdog reset `nic0` despite successful gateway checks through `vmbr0`. After the [bridge-aware watchdog fix](../scripts/network-watch.sh) and kernel reboot, VM 3102 started automatically and `alfheim` renewed its lease. TSO and GSO were both on. Over 48 watchdog runs the carrier loss counter stayed at one and the kernel logged no link drops or hardware unit hangs. |
| 27 Dec 2026 cluster recovery | [Istio and Longhorn](https://github.com/labiraus/homelab/actions/runs/52162472842) reconciled at 1.31.6 and 1.13.1. A temporary stable API setting restored sidecar admission before the matching charts arrived. MetalLB 0.16.2 succeeded on retry. After the reboots, all four workers had ready managers, CSI Pods and schedulable disks. Twelve attached volumes were healthy with 24 read-write replicas. All used ReadWriteOnce with Longhorn volume encryption disabled. Longhorn flagged missing `nfs-common`, unloaded `dm_crypt` and active multipathd. Verified the IET exclusion on all four workers. Prometheus was ready, the PVC-backed embeddings Pod returned 1,024 finite coordinates and all 18 Istio proxy containers observed in running Pods used 1.31.6. |
| 27 Dec 2026 storage and queues | [Longhorn 1.12.2 and NATS 2.15.4](https://github.com/labiraus/homelab/actions/runs/52156911313) reconciled after clearing stale manager and CSI deletion blockers on `alfheim`. Its two attachments were retained. Verified three current managers and CSI Pods, ten healthy attached volumes and 20 read-write replicas. The [single-path exclusion](recovery.md#node-local-cni-and-longhorn-recovery) and release of one unused multipath mapping restored Redis 8.10.3. NATS had three members and four replicated streams without lag. Both private backup bucket listings passed after Pi patching. CNPG still uses MinIO. |
| 27 Dec 2026 database upgrade | The [controller rollout](https://github.com/labiraus/homelab/actions/runs/52157830970) installed CNPG 1.30.2. The single writer paused twice during the manager and database updates. PostgreSQL 16.15 recovered on `helheim` with a ready write endpoint and WAL archiving. CNPG applied the dedicated Pomerium database. Local psql verified TLS, role restrictions and app database refusal, then revoked and rechecked public database and schema privileges. After cutover CNPG completed `app-db-pomerium-20261227` at 20:42 UTC. The primary archived WAL after completion. An isolated restore remains open. |
| 27 Dec 2026 Pomerium preparation | Created both [new Secrets](secrets.md#pomerium-credentials) after verifying the database certificate. The [network-isolated fixture](testing.md#pomerium-browser-and-native-oauth) passed Chromium OIDC, consent, registration, PKCE, rotation, replay refusal, revocation, proxy restart and logout with Pomerium v0.34.4 and PostgreSQL over verified TLS. The 35 chart combinations, composed overlays, installed CRD schema checks and disposable PostgreSQL restore passed. A second sign-in for `/sw.js` during the first login also preserved the original callback. |
| 27 Dec 2026 Pomerium delivery | Flux reconciled the [browser proxy](https://github.com/labiraus/homelab/actions/runs/52163680766) and [native provider](https://github.com/labiraus/homelab/actions/runs/52165587782) on every serving endpoint. Local psql verified seven Data Broker tables and live TLS connections. The operator confirmed Google sign-in. A pre-switch test registration changed from `invalid_grant` to `invalid_client` on the same empty grant request. Fresh registration returned 201. All four direct issuer paths returned 403. [Hosted validation](https://github.com/labiraus/homelab/actions/runs/52168300426) now enforces all four refusals and passed. Discovery, the anonymous status check and all ten anonymous or forged transport checks passed through public DNS. Authenticated tool use and rejection of a previously issued real token remain unverified. |
| 27 Dec 2026 Google callback | Two pre-switch callbacks failed CSRF checks at 17:58 UTC. Flux installed the [legacy cookie fix](https://github.com/labiraus/homelab/actions/runs/52149233831). After cutover, the root, legacy login start and HTML status routes followed Pomerium to Google with the expected callback and state. |
| 27 Dec 2026 UI delivery | [UI publication](https://github.com/labiraus/homelab/actions/runs/52141540457) matched `e56b044` in GHCR. The [release check](../scripts/validation/app_release.py) matched both full digests through Flux and the serving Pod before and after testing. All 22 served files matched the published image. All 53 Chromium workspace cases passed against those files with simulated APIs. |
| 27 Dec 2026 API and processor | The [release verifier](../scripts/validation/app_release.py) matched Flux, deployed chart and live image digests for [external](https://github.com/labiraus/homelab/actions/runs/52157831008), [processor](https://github.com/labiraus/homelab/actions/runs/52150814055) and [orchestrator](https://github.com/labiraus/homelab/actions/runs/52157831020). The processor snapshot passed after the stale endpoint on `alfheim` cleared. |
| 27 Dec 2026 MCP delivery | [MCP](https://github.com/labiraus/homelab/actions/runs/52145293133) from `7bedba0` uses the official Go SDK v1.9.1. The [Go client tests](../apps/mcp/sdk_test.go) covered sessionless 2026-07-28 calls, signed dates and document subscriptions. The [isolated image](operations.md#check-an-mcp-release-candidate) passed identity refusal, tool listing and exact text and binary round trips on 2026-07-28, 2025-11-25 and 2024-11-05. After [Helm publication](https://github.com/labiraus/homelab/actions/runs/52146939253), Flux, Helm and the one ready backend matched the [promoted chart and image digests](https://github.com/labiraus/homelab/commit/7f54480920ccae1e4a552a06cbac45d9410bd0e6). Signing and real-client consent remain unverified. |
| 27 Dec 2026 public checks | The [15:47 UTC failure](https://github.com/labiraus/homelab/actions/runs/52132602518) had issuer and transport 503s. The [post-build check](https://github.com/labiraus/homelab/actions/runs/52146774289) saw the previous pin before Helm finished. [After promotion](https://github.com/labiraus/homelab/actions/runs/52148499601), hosted and local probes passed for `0.0.0-uat.52145293133`. Public discovery advertised all five revisions with 2026-07-28 first. Locally all ten anonymous and forged-header transport probes returned 401, including [stateless resource reads](../scripts/validation/public-endpoints.py). The configured Codex client was signed out. |
| 27 Dec 2026 operator checks | CNPG reported WAL archiving and backup `app-db-daily-20261227030000` completed at 16:47 UTC. Through [local psql](secrets.md#generated-local-secrets), a read-only transaction confirmed the primary and 22 canon tables. External could read 22 and relay four. Neither owned tables or had UPDATE, DELETE or TRUNCATE on revisions, established accounts or audit. The bootstrap login lacked schema usage. On 16.15, the external and relay roles read schema 10, and the MCP role reported auth schema 1 without canon usage. Physical restore remains open. |
| 27 Dec 2026 review tooling | [Hosted evaluation](https://github.com/labiraus/homelab/actions/runs/52142493021) passed the [private worksheet tests](../evals/worldbuilder/test_score.py). [Validation](https://github.com/labiraus/homelab/actions/runs/52143288058) passed 22 tests including identity checks, release drift and local PostgreSQL credential handling. No live model scoring. |
| 27 Dec 2026 Worldbuilder UI at `e3153f9` | Production build, 128 component tests, 53 [workspace browser cases](../apps/ui/browser/workspace.spec.js) and 12 PWA cases passed. Two isolated Chromium profiles transferred one draft to a 320-pixel viewport. A duplicate import kept one copy and left working edits untouched until restore. Directional filters covered five verbs and ambiguity. Graph navigation, previews and creative review ran at five widths in both themes. Scripted replies only. |
| 27 Dec 2026 scripted evaluations at `a03eba3` | Processor build and 68 tests passed, including [12 scripted replies](../apps/processor/test/worldbuilder_eval.test.ts). Both skipped integrations passed separately against disposable PostgreSQL and SeaweedFS 4.51. The [Go fixture test](../apps/external/worldbuilder/evaluation_test.go) passed with the race detector, validating canon records, accepted citations, Council influence direction and Aldric’s survival draft. Live model quality remains unscored. |
| 27 Dec 2026 API at `19c4ba8` | The [disposable PostgreSQL harness](testing.md#real-browser-and-canon-database) passed migrations 001–010, role and archive checks, all three Chromium journeys, OAuth consent and grant revocation after restore, and all-table checksums. A [second preview](../apps/external/worldbuilder/preview_test.go) completed while the first transaction remained open. An immediate writer lock failed until release. The [5,000-record benchmark](testing.md#bounded-domain-load) ran 100 iterations at 5.06 ms/op on one CPU and 1.54 ms/op in aggregate with four workers. These are local domain measurements. |
| 27 Dec 2026 indexing and recovery | The isolated [canon index fixture](testing.md#canon-index-fixture) passed against PostgreSQL, NATS and OpenSearch with synthetic embeddings, actual relay and rebuild, and verified container and volume cleanup. [Three-node JetStream recovery](../scripts/worldbuilder/test-jetstream.sh) passed leader loss, quorum refusal, redelivery, restart and acknowledgement checks. |
| 27 Dec 2026 release verification | [Public validation](https://github.com/labiraus/homelab/actions/runs/52141043577) passed at `4e78c01`. The [isolated MCP verifier](operations.md#check-an-mcp-release-candidate) accepted the chart and image for `0.0.0-uat.51992151342` from `994c047` on both transports and refused the wrong source revision. Its identity and document services were synthetic. |
| 27 Dec 2026 MCP test isolation | [TestMain](../apps/mcp/main_test.go) initializes handler metrics once. The [initialize transport test](../apps/mcp/transport_test.go) passed in isolation and the full MCP suite passed three shuffled runs with the race detector. This changes only test setup. |
| 27 Dec 2026 review of [main 994c047](https://github.com/labiraus/homelab/commit/994c04768bc885e3c5929f65cfc97efec83f3424) | The [first UI run](https://github.com/labiraus/homelab/actions/runs/51990573591) failed on a GitHub 503 during Envoy CRD download. [Helm](https://github.com/labiraus/homelab/actions/runs/51990573555) and all six subsequent app runs passed. Their logs show image and chart pushes including [UI](https://github.com/labiraus/homelab/actions/runs/51992105417), [MCP](https://github.com/labiraus/homelab/actions/runs/51992151342) and [inference including its credential helper](https://github.com/labiraus/homelab/actions/runs/51992142048/job/160762444859). Local retry tests passed and disposable Kubernetes 1.37 accepted 524 resources against 79 CRDs. |
| 27 Dec 2026 public availability | DNS matched the observed WAN. Before recovery the issuer returned 503 through DNS, WAN and private Gateway with verified TLS. After `homelab-external` became ready the [public probe](operations.md#public-connectivity) passed at 16:46 and 17:08 UTC, including issuer discovery and refusal of anonymous and forged requests. MCP reported `0.0.0-uat.38179885575`. No authenticated MCP test. |
| 27 Dec 2026 control plane and SSH | `yggdrasil` rebooted at 16:30 UTC and passed API and etcd readiness. The AMD audio driver logged `DMIC gpio failed err=-2` on this and earlier boots. Outage cause unknown. Renewed the workstation login certificate through 26 January 2027 with the existing CA and verified all three principals across nine reachable hosts. |
| 27 Dec 2026 workers | The 19 November kernel log on `proxmox-node3` identified an OOM kill of VM 3103. Corosync held about 5.2 GiB. Restarting it on that idle host freed memory. After quorum returned the existing VM started and `helheim` rejoined `yggdrasil`, `jotunheim` and `niflheim` as Ready. `proxmox-node2` remained absent after Wake-on-LAN. The last `alfheim` lease was 26 November. |
| 27 Dec 2026 inference | On `helheim`, the running 6.8.0-147 kernel lacked its NVIDIA module. Installed matching 580.178.04 open driver packages from the signed Ubuntu 28 October snapshot and restarted the GPU device plugin. Used the lower-power host profile after the CPU reached 91°C. A local vLLM chat request succeeded. A temporary embeddings Pod on `jotunheim` used the same pinned image and model with a separate ephemeral cache and returned a 1,024-dimensional vector. |
| 27 Dec 2026 workloads | At 17:08 UTC all eight `homelab` Services had ready endpoints and NATS had three ready Pods. The UI release reconciled at revision 112. Prometheus remained unavailable and the original embeddings Deployment was blocked on `alfheim`. Flux still reported failed Longhorn and NATS upgrades and blocked dependent releases. |
| 27 Dec 2026 database and storage | PostgreSQL completed crash recovery on the existing volume. `app-db-rw` was serving, local read-only `psql` confirmed the primary and account lookup, and both Longhorn replicas returned to RW. CNPG archived WAL and completed `app-db-daily-20261227030000` at 16:47 UTC. The bootstrap login lacks Worldbuilder schema access. No isolated restore was run. Restarting the private SeaweedFS socket restored authenticated object listing. MinIO remains the live CNPG target. |
| 26 Dec 2026 delivery | Flux reported successful historical releases for UI 62, external 82 and orchestrator 85. The Istio repository returned 403 and the Prometheus stack was upgrading. The same retired Istio URL blocked branch CI. After the source repair, local Kubernetes 1.37 accepted 524 resources against 79 CRDs. Synthetic CI registry input allowed offline chart rendering and the missing-credential refusal remained effective. The refreshed UI lock passed the high-severity audit threshold with four moderate findings remaining. |
| 26 Dec 2026 provisioning | Terraform formatting and offline validation passed for all three components, with Proxmox download-resource deprecation warnings. TFLint reported 14 intentionally unused compatibility inputs in the two VM components. All six Ansible playbooks passed syntax checks. The simulated worker join exercised delayed and missing signatures and an existing member. No live Terraform apply, VM changes or worker join. |
| 26 Dec 2026 Worldbuilder workspace | Production UI build, 100 component tests, 29 workspace journeys and 12 PWA cases passed. With the same short answer in Chromium at 390 × 844, the transcript grew from 317 to 599 CSS pixels compared with `ad9469b`. At 390 × 500 it had 255 pixels and both the answer and Send were visible. Both themes were checked. Real mobile keyboards and assistive technology still need device acceptance. |
| 26 Dec 2026 services and operations | The disposable PostgreSQL/API browser suite passed, including concurrent world access during simulated inference, migrations 001–010 and logical restore checksums. The `go test -mod=readonly ./...` command succeeded in all 19 Go modules. Six packages had no tests. Processor build and 64 tests passed. Both skipped integration cases passed separately against disposable PostgreSQL and SeaweedFS. Local Git chart selection, link checks, Terraform CLI stand-in, Ansible syntax and rendered Minecraft switch passed. No Terraform Cloud, live host switch or storage cutover was exercised. |
| 9 Nov CI failure diagnosis and source repair | The 8 November `db1d93` runs for all six apps, Helm and standalone platform acceptance failed the CNPG backup gate on the same stale conflicting-bootstrap message; hosted logs show CNPG 1.30.1 correctly rejected `spec.bootstrap`. The source repair accepts the old and current field-specific conflict while retaining the unavailable-webhook refusal and recovery checks. In an owned kind fixture, the real 1.30.1 webhook, external SeaweedFS 4.51 and PostgreSQL 16.15 passed base backup, WAL, source removal, invalid-credential refusal, latest and named-PITR restore; both recovered all 22 canon tables and auth users with security, immutable-ledger and sequence checks. The final, stricter predicate was separately exercised against that live webhook; teardown and fixture ownership checks passed. This is local source evidence, not a hosted rerun of the uncommitted fix. The separate [8 November public run](https://github.com/labiraus/homelab/actions/runs/42487982695) failed on a connection reset for the forged `/message` probe. A [9 November hosted public-only run](https://github.com/labiraus/homelab/actions/runs/42589839106) passed on its first complete attempt (`attempts[0].ok: true`); authenticated functionality and Flux reconciliation were not tested. Normal DNS and the observed WAN matched `81.151.43.97`; the private Gateway also passed hostname-verified TLS. Local public TLS presented a leaf expiring 22 November while the hosted run presented one expiring 9 January 2027, so the different termination paths remain unexplained. |
| 6 Nov dependency source acceptance | All application Go modules passed tests with `-mod=readonly`; external/MCP/orchestrator built, and inference/PubSub race tests passed. UI: 100 component tests, 23 workspace journeys, 12 PWA cases and the real PostgreSQL/API/browser gate passed. Processor: 63 tests passed with 2 endpoint-dependent cases skipped in the unit run; its actual S3 client passed separately. Node images built and runtime smoke checks passed. The complete feature-enabled devcontainer built and its tools ran as `vscode`; explicit `GOTOOLCHAIN=auto` selected verified Go 1.27.3 from the base's 1.27.2 compiler. Kubernetes 1.37 accepted 524 renders against 79 CRDs, including refusal checks; Helm packaging and inference renders passed. Inference accounting/restore and Worldbuilder migrations 001-010/all-table restore passed. SeaweedFS 4.51 actual-client, historical-version and 5 GiB + 17 byte migration/re-export gates passed with owned cleanup. UI audit has 4 moderate/2 low advisories, none high/critical; processor audit is clean. All 17 referenced CI action tags exist. Hosted CI, controller/physical-backup fixtures for the upgraded pins, and deployment remain unverified. |
| 27 Oct cluster recovery and schema upgrade | Both Proxmox hosts returned; API/etcd and all intended Deployment/StatefulSet replicas recovered. All 40 HelmReleases Ready. Frozen backup `20261027T093222` restored in isolation: all 35 tables and 87 security/sequence entries matched. Migrations 009/010 and grants passed preservation, runtime denials and identical reruns before production upgrade to 10. Post-upgrade backup `20261027T094036` completed; temporary maintenance and the owned clone were removed. Public TLS/discovery/refusal passed; the user confirmed successful browser sign-in on 28 October. |
| 26 Oct UI/SQL source acceptance | [Committed evidence index](worldbuilder/screenshots/ux-2026-10-26/README.md): 100 component tests, 23 workspace journeys, 10 strengthened viewport/theme journeys, 12 production-worker PWA cases, and real Go/SQL migrations 001–010 with 3 API browser journeys and full logical restore. Exact source/build hashes are in the evidence JSON. Ask/Create answers are fixtures; no live-model/device/deployment claim. |
| 19 Oct PWA source | [Retained responsive screenshots](worldbuilder/screenshots/pwa-2026-10-19/README.md) cover both themes at five widths with fixture APIs. Schema-9 governance/device contracts are implemented; desktop screenshots do not establish Android acceptance. |
| 19 Oct CI repair | Source `59eaadbdff40d34e2fb8b1ec8b6c5463d8c647b7` failed [UI 39233407115](https://github.com/labiraus/homelab/actions/runs/39233407115) and [platform 39233407076](https://github.com/labiraus/homelab/actions/runs/39233407076) on an ambiguous browser locator and retired-role/19-table backup seed. The corrected exact selector and 22-table seed/restore assertions passed local Go/SQL/browser and physical latest/PITR recovery with source removal and cleanup. No passing hosted repair rerun is retained. |
| 19 Oct independent inference | Retained source record reports proxy race/accounting/restore checks, schema-10 upgrades, local Helheim eleven-case quality and synthetic Envoy/Cilium credential tests. Synthetic credentials do not prove AWS PKI; no proxy publication/deployment claim. |
| 13 Oct UI deployed checkpoint | Source `ee1feba`, complete [UI publication 38405146042](https://github.com/labiraus/homelab/actions/runs/38405146042), Ready Helm revision 60, ten served assets matched, nine deployed-asset fixture journeys and public refusal checks passed. Production Google/model/multi-human journeys remained unverified. |
| 12 Oct branches / story outcomes | `ceaeb29`: UI `38197879801` and external `38197879785` complete publication; `c342848`: UI `38198900178` includes real disposable story-to-reviewed-outcome browser acceptance. Actual deployed human workflows remain separate. |
| 12 Oct canon semantic | `ef1e9fc` passed complete app/platform source publication; `5419134` passed [real index platform 38191883197](https://github.com/labiraus/homelab/actions/runs/38191883197). A pinned CPU-model smoke ranked four expected paraphrase matches first. Synthetic-index and small real-model tests do not prove production quality or activation. |
| 11–12 Oct mesh | `721a312`: [platform 38190854271](https://github.com/labiraus/homelab/actions/runs/38190854271), external `38190854678`, orchestrator `38190854531` passed. Actual Cilium/Istio fixture and owned cleanup; physical estate parity remains separate. |
| 11 Oct storage tooling | `28cd70d` / `70dca55`: [38185792059](https://github.com/labiraus/homelab/actions/runs/38185792059) / [38186045068](https://github.com/labiraus/homelab/actions/runs/38186045068), actual Go/Node clients, explicit MinIO dialect and coverage cases. Ordering `626c905`: `38139117870`; multipart `904cc45`: `38138008247`; reference coverage `c0fda1b`: `38137124323`. Includes 5 GiB + 17 byte migration and uncertainty refusal; no production cutover. |
| 11 Oct platform recovery | CNPG `f59eb12` / `38147505119`, Velero `1076dea` / `38149569293`, Prometheus admission `020c4f0` / `38151131241`, TSDB `a67f7f3` / `38152998843`: complete recorded fixture/platform and applicable publication. Older fixtures used then-current schema inventories; current source requires 23 populated tables. |
| 11 Oct native MCP | Backup `20261011T203021`, external publication `38175617058` and MCP pin `38173624785`: actual client consent, initialize, 15 tools and a 42-byte document matching source passed. A later session separately verified the conversation connection; later tool count is below. Earlier Google DCR and stale-bridge failures were resolved in that record, not current blockers. |
| 11 Oct core application | Live schema 8, dedicated identities, native MCP consent/tools/document reads, operator publication/audit, AI and generation restart checkpoints were recorded. MCP `38179885575` exposed 20 tools on both transports. These historical self-review semantics do not describe schema-9 governance. |
| 11 Oct document recovery | Processor source `fd0ac3e`, deployed artifact `38182654891`: actual worker ownership-loss recovery and final read-only comparison recorded 115 processed texts, 2 unsupported images, 374 chunks and 133,440 source bytes. Original 2,199 lifecycle rows retained fingerprint `4905c033579662ce1e9ce401216ae3eb`. |
| 11 Oct pre-cutover storage/recovery | SeaweedFS snapshot and 33-object CNPG copy/restores passed isolated comparison; later source preflight read 119 versions and covered 116 restored references with `writersFrozen:false`, `migrationReady:false`. Schema-8 backup `20261011T225138` and isolated Prometheus recovery (45 series / 27,360 samples) were recorded. Production cutover/new backups and owned cleanup were not established. |

## Minecraft switch observation

On **1 November 2026**, `nidavellir` switched from `ftb_skies_2_aero` to
`just_create_smp_2`, pinned to CurseForge client file **8718376** (Just Create SMP
Season 2 **1.0.3**), Minecraft **1.21.1**, NeoForge **21.1.233**, Java 21.
The new profile has a fresh world; all prior profile data remains intact.

Aero was flushed and stopped for a complete cold `data` archive. The VM archive
`/srv/minecraft/archives/ftb-skies-2-aero-before-jcsmp2-20261101.tar.gz` and the
independent operator copy under ignored `.local/minecraft-20261101/` matched
SHA-256 `86fcf00ffa0c00f12873e6954a9f6eed49be93812ccc233072696e28f6e977f2`;
tar listing passed. The archive is 3,954,823,084 bytes. Existing backups were retained.
No copy to `svartalfheim` was made in this session.

Ansible syntax and repository template rendering passed. Deployment used the
rendered profile and switch helper over Windows SSH, retaining secrets on the VM;
the full remote Ansible playbook was not run because devcontainer SSH host-key
verification failed. No SSH trust was changed. After the final restart, startup, authenticated RCON, shared server-property
verification and workstation LAN TCP 25565 passed. At **15:35 UTC**, logs showed
a successful player login and RCON listed one online player. Public DNS was not
independently probed, and voice-chat UDP reachability was not tested.
The VM had approximately **4.3 GiB free**, so capacity expansion or separately
reviewed backup offloading remains necessary for comfortable world growth.

## Minecraft storage offload attempt

On **5 November 2026**, live Minecraft remained at **20 TPS**, with sampled
average tick times of **5.5–7.3 ms** against the 50 ms budget. The workstation's
public-address connection used its WireGuard interface; TCP connection probes
took **279–361 ms**, versus **4–16 ms** to `192.168.8.126:25565`. These are TCP
connection measurements, not an in-game ping trace. The VM disk was **98% full**:
about **64 GiB** in historical archives, **30 GiB** in four inactive profiles,
**1.3 GiB** in the active Just Create profile and **15 GiB** in Docker overlay data.

The user authorized moving old worlds to private S3. Svartalfheim's external
disk was mounted with **5.2 TiB free**; its wired link negotiated **100 Mb/s**.
The enabled private S3 socket had failed while SeaweedFS was active. Starting
the existing socket restored authenticated S3 access and anonymous HTTP 403.
No SSH trust changed: the valid certificate already in `.devcontainer/ssh/`
worked, whereas the workstation's default certificate was expired.

The attempt created `minecraft-backups/nidavellir/offload-20261105/`. Two archives
passed full S3 readback SHA-256/size checks. Only the readable **41,429,084-byte**
`ftb_skies_2_aero-world-20260821T165800Z.tar.gz` was removed locally. The
**83,623,936-byte** `atm11-20260424T192419Z.tar.gz` failed tar validation and was
retained locally despite its verified byte-for-byte S3 copy.

During the third upload, svartalfheim stopped answering SSH/S3. The transfer was
terminated; all remaining archives and all inactive profiles stayed on the VM.
After SSH recovered, kernel logs showed **SeaweedFS OOM-killed at 20:06:48 UTC**
and repeated undervoltage events. The host has **905 MiB RAM** and about **904 MiB
swap**; SeaweedFS restarted automatically. This is an **incomplete offload**, not
disk-capacity remediation. Resolve the storage host's power/memory constraints
before resuming bulk writes. Private scripts, checksums and logs are under
`.local/minecraft-offload-20261105/`; the S3 manifest records per-object results.
Both completed objects passed another full readback after SeaweedFS restarted;
the attempt's unfinished multipart upload was aborted and the manifest explicitly
marked incomplete. Temporary credential copies from that attempt were removed
from both hosts.

The authorized serial retry used **8 MiB** objects, per-part readback and
reconstruction manifests under `nidavellir/offload-20261105/chunked/`. Its
checkpoint was on `nidavellir` under `/home/ubuntu/minecraft-offload-20261105/`.
The active world was excluded.

On **28 December 2026** the VM’s final chunked report matched the private
S3 manifest and marked the retry complete. The workstation reports were
intermediate checkpoints. Both manifests together account for all **15 archives**
(67,743,612,723 bytes) and **four inactive profiles** (27,534,026,222 compressed
bytes). The chunked report records readback and removal of 13 readable archives
and four profiles compared to their sources. Rechecked all 17 child manifests,
11,353 ordered part keys and sizes, and the two unchunked SHA-256 hashes.
There were no extra objects or open multipart uploads under the prefix.
Independently reconstructed `atm10_aeronautics` from 169 parts. All part
hashes and the combined SHA-256 matched for 1,409,375,061 bytes. Gzip
validation passed and the 21,960 tar entries included a nonempty `level.dat`.
Removed the temporary archive without extracting or switching profiles.

The VM retained only the malformed ATM11 archive, whose hash matched S3,
and the active `just_create_smp_2` profile, still targeted by the data symlink.
The filesystem was **20% used with 93 GiB available**. No runner was active
and the runner’s credentials file was absent. The storage host had 162 MiB
available after the checks, no throttling and no recorded kernel OOM or
undervoltage this boot. Preserve both manifest trees and follow the
[restore procedure](minecraft.md#offloading-inactive-profiles) before switching.

## October 2026 recovery and schema upgrade

On **27 October 2026, 09:42 UTC**, following the user's reboot of both Proxmox
hosts, all five intended online Kubernetes nodes were Ready. API/etcd readyz
passed. `midgard` remained cordoned/offline in its documented intermittent state;
its Cilium, kube-proxy, GPU and retained engine-image Pods account for offline-node
readiness gaps. No node was force-fenced and no production Pod/PVC/replica was
force-deleted. The workstation SSH certificate expired on 1 August; no SSH trust
was replaced and Kubernetes recovery did not require a PKI reset.

The Helm controller's live-only hostname pin to `alfheim` had stranded it for
seven days. Removing that selector restored leadership on `niflheim` and resumed
published upgrades. All **40 HelmReleases** and discovered Flux sources were Ready
at the final check. All **47 Deployments/StatefulSets** met their configured replica
counts. External revision **81** uses artifact `40412803991`, orchestrator revision
**84** uses `40412804004`, processor revision **45** uses `39406630859`, and UI
revision **62** uses `40412804078`. These are observed deployment identities,
not signature or full source-provenance verification.

PostgreSQL reattached its original storage after `alfheim` returned. Local `psql`
confirmed two registered users, twelve worlds and schema 8. The browser's reported
`identity validation failed` matches the API's database-error path. The user approved
schema 10 after a fresh backup and isolated restore rehearsal. External, orchestrator
and processor were paused, including their releases and the processor scaler;
backup **`20261027T093222`** then completed against the unchanged MinIO source.

The backup was restored with PostgreSQL 16.13 into the owned, network-isolated
`recovery-upgrade-20261027` namespace. All **35 application tables** and **87
security/sequence entries** matched the frozen source exactly. Separate role,
membership and schema-owner comparison also passed. Migrations 009/010 and canon
grants ran as the independent owner; auth grants ran separately as `app`. Legacy
content, immutable history and sequences were preserved. Converted memberships
received new authority IDs through the existing trigger; historical reviews stayed
unchanged. New defaults, runtime permission denials and identical migration/grant
reruns passed. The clone had no application exposure or backup destination and
was deleted, including its namespace/PVC, after validation.

Production received the same hashed SQL, reached **schema 10 / 22 canon tables**,
and matched the rehearsed data/security/sequence state apart from independently
generated membership IDs and migration timestamps, which were checked separately.
Live external, relay, native-MCP and legacy-app permission checks passed. The canon
owner's login was closed again; original role attributes, memberships and schema
owners matched. All three writer releases and replicas resumed, KEDA's pause was
removed, and external/orchestrator started successfully. A fresh post-upgrade
backup **`20261027T094036`** completed; CNPG Ready, ContinuousArchiving and
LastBackupSucceeded were True. Existing backups and migration sources remain intact.

Prometheus, vLLM and both OpenSearch Pods were Ready. vLLM's live 80 GiB `emptyDir`
cache required a fresh unchanged-model download; it was allowed to finish. All
three NATS health checks passed; KEDA reported a valid zero backlog. OpenSearch
had both nodes, all 16 primary shards active and no pending tasks; yellow reflects
two unassigned replicas on its single data node. All attached Longhorn volumes
were healthy; an older detached restore volume was retained. Istiod's single
replica was healthy, but CPU autoscaling still lacks `metrics.k8s.io`; no metrics
server was present in the discovered desired configuration.

Normal DNS and observed WAN both returned `81.151.43.97`. Public reports at 09:12,
09:15 and **09:40** passed with `attempts[].ok: true`, including discovery and
anonymous/forged-header refusal. These are local normal-DNS observations, not
hosted-runner or authenticated acceptance. The public TLS leaf expires 8 November;
private Gateway `192.168.8.240` served the configured leaf expiring 9 January 2027.
Both verified for `mcp.labiraus.com`; differing termination paths still need
explanation. Public/private MCP discovery bytes matched. No Labiraus MCP connector
was available in this session. On **28 October 2026**, the user confirmed successful
browser sign-in after retrying, resolving the reported signed-out/identity-validation
incident. This is user-reported login acceptance; broader authenticated browser
journeys and native MCP flows were not revalidated by this recovery.

Private snapshots, backup records, full fingerprints, SQL hashes, rehearsal and
production acceptance, and public reports are under `.local/recovery-20261027/`.
No private recovery material was committed.

## Evidence custody

The 9 November local backup evidence is under `/tmp/homelab-ci-backup-fixed-20261109-U3ZaU2/`; the failed reproduction and hosted logs are also session-local under `/tmp/homelab-ci-*`. They contain no production data and are not committed evidence.

The 6 November source-check logs are session-local `/tmp/homelab-finish-*.log`;
platform schemas/renders are under `/tmp/homelab-finish-platform/`. They are not
committed artifacts or evidence of publication/deployment.

Committed screenshots, logs and hash manifests remain beside their evidence READMEs.
Private recovery records were documented under `.local/lan-recovery-20261011/`,
including `live-ai-acceptance.json`, `live-mcp-acceptance.json`, generation recovery,
document/worker recovery, source-history/reference inventories and
`prometheus-history-restore.json`. They are not committed evidence and their content
has not been revalidated by this documentation task.

The CI-repair record cited `/tmp/worldbuilder-ci-backup-retry/backup-result.json`
with SHA-256 `180609d72dd28a276b58202967d0493dc99779989c6486e879be59b888a2c2b2`;
public diagnostics cited `/tmp/public-endpoints-current.json` and LAN/WAN companions.
Those `/tmp` CI-repair/public-probe reports and `/tmp/inference-gateway-complete/acceptance.json` are unavailable in this checkout. The private recovery directory exists, but its contents were not revalidated. Never convert a missing report into fresh
verified evidence or publish its private kubeconfig/Secret subdirectories. Keep
full old chronology in Git history; add new evidence here only after observation.

The recorded canon-index CI artifact hash is
`9473f716dfaab3a427289d3ffaaf3977f74c47ddeaf9c8fbcb3f5df6171c1068`
(run `38191883197`); private retained copies were recorded under
`.local/lan-recovery-20261011/index-ci-evidence/`.

The 12 October semantic-index record identifies hosted job `114637957772` in run
`38195776765`, artifact `11723596632`, SHA-256
`94d6e26bb9b103fa36a452cd8d4cd571e99e2f46ee67359d6b623715f5684316`.
Its eight tests and cleanup passed; the private copy was recorded under
`.local/lan-recovery-20261011/canon-semantic-evidence/` and was not revalidated here.

The 11 October mesh record notes that ten old hosted artifacts containing twenty
fixture-generated keys were removed after sanitized, hash-verified copies were
retained under `.local/lan-recovery-20261011/mesh-ci-evidence/`. Sanitized bytes have
different hashes from execution originals. Revision `d7df943` introduced screening;
`220b8d4` passed the complete request matrix, and the later `721a312` publication is
in the ledger above. This is retained incident history, not a fresh remote listing.

Other 19 October inference report paths cited by the source record are `/tmp/inference-unit-complete.log`, `/tmp/inference-proxy-tariff-final.log`, `/tmp/inference-worldbuilder-postgres-corrected.log`, `/tmp/inference-physical-backup-retry.log`, `/tmp/inference-local-quality-final/quality.jsonl`, `/tmp/inference-local-quality-final/measurements.json`. These session-local reports are unavailable here.
