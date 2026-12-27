# Application rules

Apply the root policy and these directory-specific constraints.

## Working Rules

- Keep each app independently runnable, testable, and understandable.
- Prefer shared code in `apps/pkg/` only when logic is genuinely reused across services.
- Preserve the current implementation choices of each app unless the task explicitly changes them.
- When changing app behavior, also update the app-level README and any affected Helm chart values or manifests.
- When changing HTTP routes, configuration expectations, or health behavior, check both the service code and the corresponding deployment/chart config.

## Repo-Specific Notes

- `external/` is the public Go service
- `mcp/` is the Go MCP service
- `orchestrator/` is the internal Go document control plane and optional canon outbox/index worker
- `processor/` is the TypeScript Node HTTP/LangGraph service and NATS JetStream worker
- `ui/` is the Vite frontend
- Worldbuilder reasoning is in `apps/external/worldbuilder/reasoning.go`, HTTP routing in `worldbuilder/http.go`, and startup checks in `apps/external/worldbuilder.go`; there is no `worldbuilder/api.go`. Discover actual files before reads.
- Run UI npm commands from `apps/ui`; there is no root `package.json`.
- UI styling lives in `apps/ui/src/styles.css`; there is no `App.css`. Scoped canon views consume published records and submitted filters, never staged edits, unsaved inputs or the editor's independent reference catalog.
- `pkg/` contains shared Go helpers used by application code

## Build and canon boundaries

- When updating shared Go dependencies or the Go version, tidy and test each consuming service as well as the shared module. Service-local replacement dependencies participate in its module graph; use `go test -mod=readonly ./...` to catch incomplete manifest updates.
- There is no root `go.mod` or `go.work`. Run Go checks from each module directory (for example `cd apps/external && go test ./...`); CI must use the same working directory.
- When a tool's working directory is already an app directory, pass app-relative paths to formatters and scripts; do not repeat the repository's `apps/<name>/` prefix.
- Worldbuilder canon credentials belong only to external. Processor and MCP must not receive the schema owner/runtime login or human publication authority. Mesh identity/header isolation must be validated before enabling the feature.
- A successful source or artifact publication is not evidence of cluster readiness.
- Istio native sidecars appear in `initContainers` with `restartPolicy: Always`; inspecting only `containers` can falsely suggest missing injection. Check sidecar status and the actual workload certificate before judging mesh identity.
- Fictional record `from`/`until` and query `at` ticks span signed int64. Preserve original JSON number tokens at JavaScript and generic Go boundaries; JavaScript carries unsafe ticks as decimal strings. Never restrict canon to JS safe integers or convert already-rounded Numbers to BigInt. Keep numeric persisted history/hash encoding stable; test both extremes, equivalent quoted/numeric retries and half-open historical reads when changing date handling.
- AI proposal candidates must retain their generation `baseRevision` when persisted; never replace it with a newly fetched revision to avoid a conflict. Rebase explicitly and obtain fresh review.
- Build AI evidence fixtures from the actual Go `Record` contract. Use `string` for text-valued fields in both the type schema and the fact's `valueType`. A source description belongs in `attributes.description`. The canonical API rejects a top-level `description`. Direct processor JSON smoke acceptance does not prove canonical request compatibility.
- Manual editor staging must also retain the displayed revision and original before-state. Refreshing canon must not silently change a draft's base revision. Reconciliation creates a fresh draft with explicit conflict choices and the current publication policy.

- Generated story candidates must retain their inspected sessionVersion when saved; do not substitute a refreshed session version. Definitions and narrative premises retain their original revision/timeline pin. Compare persisted JSONB semantically in tests, since PostgreSQL may reorder object keys without changing content.

- Browser acceptance may use fixture identities only in Go `_test.go` code serving loopback/disposable data. Never add a runtime authentication bypass; restrict fixture browser requests to the local origin. For native selects, prefer their accessible combobox role when exact label matching includes option text.
- Before repeating the full disposable browser harness after an environment failure, prove a standalone Chromium render/click with its actual cached binary, library paths and Fontconfig configuration. A browser download alone does not install shared libraries or usable fonts; distinguish launch/render failure from an application regression.
- Interactive SVG links need comfortable hit areas and keyboard access. Verify actual browser clicks without forced actions; a clickable-looking thin path alone does not prove usable navigation.

- Storage SDK replacements must preserve application interfaces, `MINIO_*` compatibility keys, private endpoint/credential scope and error propagation. Use signed HTTP boundary tests plus the disposable actual-client SeaweedFS gate; do not mask vulnerable transitive packages with incompatible module/API overrides or treat a client replacement as storage cutover.
- Document/citation `processingVersion` is a derived-index generation, never an S3 version ID. Current lifecycle constructors omit S3 markers; audit actual stored legacy/extended JSON and explicit `version_marker` columns when preparing migration coverage. Historical audits can survive deleted inventory rows, so do not limit reference export to joins against current documents.
- Legacy document IDs are not always `s3://bucket/key` URIs. Resolve source identity through the inventory's explicit bucket/object-key fields when comparing bytes or migration coverage; stripping an assumed URI prefix misidentifies retained legacy documents.
- Node application images must copy the committed lockfile and use `npm ci` (with `--omit=dev` for production dependencies). Exclude local `node_modules` and generated output from the context so a later `COPY` cannot overwrite the tested dependency tree. Validate complete images when changing their dependency installation.

- Calendar presentation uses the requested canon/search snapshot metadata, including filtered pages. Never derive it from current world metadata or staged settings. Full-range date facts use the `tick` type and canonical int64 strings; legacy numeric date facts retain safe-integer semantics. Audit SQL projection constraints and columns when extending Record fields or value types; snapshots alone do not establish database compatibility.
- When advancing the Worldbuilder schema, search every app's startup checks, including orchestrator generation workers, and exercise them against the migrated disposable database. External publication tests alone do not cover relay/worker activation compatibility.

- Schema 9 uses collective Authors, Readers and global Administrators. Administrative publication policy is versioned separately from canon; old `reviewPolicy` fields remain historical and cannot change governance. Independent reviews exclude every proposer; unanimous policy includes an Author proposer. Administrator publication overrides require an immutable reason and bypass approval count only. Reevaluate policy/membership authority, protect final Authors/Administrators and retain historical approvals. Runtime cannot directly mutate grant rows or immutable established-account ledgers. Never weaken original revision, private-session ownership or validation checks.

- Exercise the production Worldbuilder publish helper in disposable broker tests. JetStream rejects passing both `nats.Context` and publish `nats.AckWait`; use a timeout-bearing context so bounded acknowledgement and shutdown cancellation share one option. Direct test-only publishes missed this live relay failure.

- Startup dependency routes can lag workload readiness. Keep canon index initialization bounded and cancellation-aware, with workers/readiness withheld until it succeeds; verify persistent refusal as well as recovery.
- Stored vectors do not prove semantic retrieval: inspect the actual query and canonical reconciliation. The retained `pkg/embeddingutil.EmbedText` is 384-dimensional token hashing, not model inference; do not use it as a silent semantic fallback. Canon GET discovery remains lexical; optional metered POST search uses `pkg/canonsearch`. Synthetic-model/real-index acceptance proves that integration, not production model quality or activation. OpenSearch sorted nested hits can return null `_score` despite `track_scores`; validate the explicit score/ID sort values and refuse missing/partial evidence rather than turning null into zero.
- Inventory scans need provider version listings and `IsLatest`; ordinary listings omit version IDs, and MinIO HEAD can omit the header for a literal-null version. Retain the explicit `null` marker, exclude deleted/history entries, and apply object limits after filtering. Reconcile mutable inventory through its normal workflow without rewriting immutable audit markers.
- Changed scanned source identities must advance the derived processing generation beyond both desired and completed versions. An unchanged scan must preserve those versions. Reusing the scan default after a source change leaves pending rows whose messages the processor correctly discards as completed; recover those rows through normal reprocessing, never by clearing immutable history or resetting completed versions.
- Durable document `processing` status is not a live ownership lease. Hold an exclusive database session lock through checkpointing, prove actual owner loss/recovery, delay duplicate retries, and fence both OpenSearch writes and database completion/error writes by generation. Drain/pause consumption when first replacing workers that lack this protocol; source text and immutable lifecycle history remain intact.
- Queued document reads must pass both the source version and ETag to S3. Preserve opaque/literal-null IDs, use conditional reads, and never fall back to the newest object after a pinned read fails. Drain source work before cutover and reconcile current destination identities through the ordinary inventory workflow.
- Keep model citation IDs distinct from record IDs. A generated put can carry one record identity and derive its redundant outer target; explicit mismatches must still fail. Factual abstention cannot be applied unchanged to requested provisional drafts/stories, and a single successful factual smoke is not broad workflow acceptance.
- Validate document ingestion against an actual registered ML model and OpenSearch pipeline before scanning source data. Pipeline creation and processor readiness do not prove indexing. Bound text before word analysis, preserve Unicode surrogate pairs and raw quotes/newlines, and prove full chunk coverage: native whole-document analysis has a token ceiling and native character splitting can split a surrogate pair. Match filters to the actual keyword mappings rather than assuming `.keyword` subfields.
- Distinguish background record batches from model HTTP inputs. The current private TEI chart permits eight inputs per request; canon's approved batch ceiling is 32 records, each potentially many chunks. Stream those records through eight-input requests and verify the actual backend limit before changing it.
- Initial world canon is revision 0 and must enqueue its index event in the creation transaction, not only on later change publication. Event decoding must distinguish explicit zero from missing/null revision fields. Test atomic rollback, exact creation retries and the actual broker/projector path when changing this lifecycle.
- Snapshot branches copy the complete timeline-scoped set through ordinary reviewed proposals, within the existing operation/world limits. Unscoped catalog/settings remain shared. Resolve typed references, preserve exact historical/time pins and derive creation origin from immutable proposal/audit state, never labels or editable attributes. New identities include retired-ID refusal; stale branch creation requires a fresh complete proposal rather than partial record reconciliation.
- HTML identifier patterns need a literal escaped hyphen in Unicode-set (`v`) mode, including at the end of a character class. Use a JavaScript string such as `"[a-zA-Z0-9_\\-]{1,64}"` and verify native Chromium `validity.patternMismatch`; a malformed pattern may be ignored even when ordinary component tests pass. Keep the independent server-side identifier validation.
- Bind branch audit lineage to canonical UUID strings and use the loaded proposal ID in subsequent lookups. Alternate UUID spelling in a request or URL must neither lose historical origin nor bypass the no-partial-rebase rule.

- Release the Worldbuilder preparation transaction before waiting for remote inference. Reacquire the world lock and recheck current authority, pins and any active claim before recording completion. Exercise concurrent reads and changes during the provider call.
- World conversation state is scoped to the world/account and uses schema-9 shared conversations with immutable revision/timeline/time pins. Private story turns remain separate. Inference claims commit before work; resume by reading existing results, never automatically repeating a started request. Never reuse the document assistant’s persistence as world canon/chat storage or present cached model prose as canonical evidence. Preserve submitted scope on background/save refresh, original generation pins on saves and exact source scope in inspector links.
- World hash deep links must survive pending authentication. Browser navigation helpers wait for the attached world navigation DOM container (hidden links are absent from role queries) before deciding whether a responsive drawer is needed; a loading desktop must not be mistaken for a collapsed mobile navigation.
- Sticky world navigation and source inspectors must clear the measured application header, including at the bottom of the page where the footer constrains their grid. Verify actual hit targets after scrolling and resizing; a visible DOM node or a passing flow that auto-scrolls before clicking does not prove the control is unobscured.

- Independent inference uses schema 10 proxy-mode zero-cost USD audit rows. Legacy allowance aggregates must filter `accounting_mode=legacy`, while active concurrency still includes both modes. Otherwise rolling back after a free proxy attempt can falsely exhaust legacy quotas or report mixed currencies.
