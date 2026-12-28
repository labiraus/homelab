# Worldbuilder frontend

Local image builds behind TLS inspection can pass `--secret id=build_ca,src=/path/to/ca-bundle.pem`. The optional CA is mounted only for locked npm installation and is not retained in the image.

React/Vite PWA for Worldbuilder and retained Labiraus document tools. Read the
[experience and journeys](../../docs/worldbuilder/experience.md) before UX changes,
[API](../../docs/worldbuilder/api.md) for authority/persistence, and
[status](../../docs/status.md) for dated evidence and release gaps.

## Local development

Run from `apps/ui`:

```bash
npm ci
npm run dev
```

The development server listens on `0.0.0.0:3000`. Set `VITE_API_BASE_URL` when
using a separately configured API origin. Production build is `npm run build`;
`dist/` is generated and must not be committed.

## Tests and image

```bash
npm audit --audit-level=high
npm test
npm run build
npm run test:workspace
npm run test:pwa
```

Install the pinned Playwright Chromium and OS dependencies first. Build once before
browser gates and keep `dist` unchanged until they finish. Workspace tests use HTTP
fixtures; PWA tests use the real production worker with fixture APIs. For real
SQL/API Chromium journeys run, from repository root:

```bash
WORLDBUILDER_TEST_TRANSPORT=exec WORLDBUILDER_BROWSER_TEST=1 bash scripts/worldbuilder/test-postgres.sh
```

`test:browser` selects those actual API journeys and requires that launcher.
Artifacts use `WORLDBUILDER_BROWSER_ARTIFACTS` or `/tmp/worldbuilder-browser-artifacts`.
An owned loopback forward with `WORLDBUILDER_BROWSER_URL=http://127.0.0.1:19473`
lets workspace fixtures inspect deployed assets; it does not authenticate production
API/model journeys. See [testing](../../docs/testing.md).

`dockerfile` builds locked dependencies with `npm ci` and serves static output via
Nginx. Docker context excludes local dependencies/output/env. CI gates publication
on components, workspace and real API/browser checks, then validates actual index/
compiled assets with `browser/image-smoke.py` inside the image with networking off.

## Code and routes

| Area | Source |
| --- | --- |
| World shell, routing and review handoffs | `src/Worldbuilder.jsx` |
| Threads, pins, composer and result continuity | `src/WorldWorkspace.jsx`, `src/worldWorkspace.js` |
| Change previews and verification against saved proposals | `src/WorldChangePreview.jsx` |
| Answers, sources and editable candidates | `src/WorldResponse.jsx`, `src/WorldDraftArtifact.jsx` |
| [Document passage to reviewed source](../../docs/documents.md#proposing-a-source-from-a-document) | `src/WorldDocumentSource.jsx`, structured editor in `src/Worldbuilder.jsx` |
| Structured records, governance and reconciliation | `src/WorldRecordEditor.jsx`, `src/WorldAdministration.jsx`, `src/WorldHistory.jsx` |
| Focused relationships, overview, chronology and branch origin | `src/WorldRelationships.jsx`, `src/WorldViews.jsx`, `src/WorldTimelineBranch.jsx` |
| Private setup and scenes | `src/WorldStorySetup.jsx`, `src/WorldStoryScene.jsx` |
| Device writing, candidate history and immutable queue | `src/worldOffline.js`, `src/WorldCandidateVersions.jsx`, `src/useLocalWriting.js` |
| Shared styles | `src/styles.css`, `src/editorial.css` |

World links use `#/worlds/{world}/{workspace|explore|drafts|stories|settings}`.
Source links carry `record`, `revision`, `timeline`, optional exact `at`; proposals
use `proposal` and stories use `session`. Preserve hash links through authentication
loading. Exact fictional ticks require JSON source-token support and decimal strings
outside JavaScript's safe range; unsupported browsers report update-required.

Shared messages and final results persist when the API advertises support. The
`conversationText` and `reasonReferences` capabilities control optional request
fields. Play stays private. The active thread supplies the displayed pin and
relationship view independently of Explore filters. From an Ask preview, **Show
relationships** opens a paged view of published edges. For supported English
questions, a single matching subject, predicate and type can offer a
[directional filter](../../docs/worldbuilder/experience.md#journey-4--explore-relationships-visually).
Applying it is optional. **Open in Explore** carries
the selected record and the saved conversation ID when available. With offline
writing enabled, **Keep view on this device** remembers the selection, filters
and page history for that answer across reloads. Unsent shared messages
survive polling while mounted. An unchanged retry sends the same ID and body.
With offline writing enabled, keep individual versions of a saved thread’s
candidate on the device. [Move one version](../../docs/worldbuilder/experience.md#moving-a-draft-between-devices)
by exporting it and importing it on the same answer under the same account.
On schema 11, members can also enable private sync per account, answer and
device. Kept versions remain separate until deleted. Automatic recovery copies
and proposal receipts stay local. The latter link back to the result here.
Applied proposal edits and reasons on saved answers also get a per-editor
recovery copy when offline writing is enabled. After reload use **Restore
working edits** on the same answer. Wait for the local save confirmation
before leaving. Unapplied fields and edits in temporary chats can be lost.
Recovery does not queue a save. Save receipts distinguish
device queueing from server persistence. Never repin or replay inference implicitly.

The account menu retains online document tools: inventory, scan, search/context,
history, guarded text edits/reprocess, object browser/upload and assistant/audit
routes. `/api/documents/events` supplies best-effort notifications. Static legal
pages remain at `/privacy-policy.html` and `/terms-of-service.html`.

Inference provenance distinguishes free local, estimated cloud, reserved/uncertain
and historical allowances. Profile selection is deployment configuration; there is
no browser paid-provider toggle.
