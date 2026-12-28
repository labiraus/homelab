# Worldbuilder experience

This is the canonical product and behavioral acceptance specification. It preserves
requirements that are not yet implemented; the source boundary below and
[status](../status.md) distinguish capability from acceptance. Server contracts in
[API](api.md) govern permissions, persistence, pins and publication.

## Product intent

Worldbuilder is a conversational creative workspace. Ask, Create, Change, Explore
and Play are intentions within one experience, not five disconnected forms. Canon
is authoritative; AI is an interface and collaborator. Users must be able to act on
a useful result without reconstructing their task in another screen.

| Intent | Useful result | Canon impact |
| --- | --- | --- |
| Ask | Readable grounded answer, uncertainty, linked source/entity previews | None |
| Create | Editable draft, comparison/refinement, explicit save/propose | Draft only |
| Change | Clarification when ambiguous, affected facts, before/after and review | Governed proposal |
| Explore | Focused relationships, chronology, source detail and return path | None |
| Play | Private scene, choices/freeform actions, versioned save/resume | Provisional session only |

Never imply that generated prose is created canon, that a green deterministic check
proves semantic truth, or that a queued device save is confirmed server persistence.
A consequential ambiguous assertion needs clarification before a write proposal.
Direct structured editing and read-only browsing must remain available without AI.

## Experience

Worldbuilder is an editorial studio: warm neutral light surfaces, ink-dark mode,
restrained blue actions, serif headings and readable sans-serif controls. The
five sections remain Workspace, Explore, Drafts & Proposals, Stories and World
Settings. The header brings together the Worlds library, world picker, world
menu, search and account. Search opens Explore and focuses its search field.
The second row shows the active context and opens the review queue. Its count
covers loaded proposals ready for review or approved. A “+ loaded” suffix means
there are more pages. Narrow layouts use focus-managed drawers and sheets.

Keep the writer’s question, answer and cited sources together in one reading
column. Start at the new exchange when it fits, otherwise show the start of the
answer. Leave the composer in view, with the intent, audience and Send on one
row. Choosing Play changes the destination of the next turn. The existing shared
transcript and its link remain shared.

Content states (Published canon, Established account, Local draft, Suggestion,
Proposal, Hypothetical, Private session) are separate from synchronization states
(Saved on this device, Waiting to sync, Synced, Needs sign-in, Needs resolution).

## Shared visual and interaction specification

| Token | Light | Dark |
| --- | --- | --- |
| Canvas | `#f6f3ed` | `#15191e` |
| Surface | `#fffdf8` | `#20262e` |
| Muted surface | `#f3efe6` | `#191f26` |
| Main text | `#24282e` | `#f1eee8` |
| Secondary text | `#62615e` | `#b4b2ad` |
| Border | `#d8d2c7` | `#414951` |
| Action/focus | `#285ea0` | `#8bb9ef` |

Bundle IBM Plex Serif for editorial headings and IBM Plex Sans for controls and
body copy, with Georgia/system fallbacks. Prose uses 1.7 line height and a 74ch
maximum measure. Controls have 44px minimum height; visible keyboard focus uses a
3px outline with 3px offset. Compact secondary labels do not replace accessible
names. Status is expressed in text as well as color. Respect reduced motion.

Cards share surface, border and spacing. Buttons use action verbs and one primary
action per task. Editors retain entered values on failure. Comparisons label the
original, current and proposed versions. Deterministic validation and advisory AI
findings remain separate. Loading uses a status announcement; errors explain a
recoverable action; empty screens explain what can be created or downloaded.

| Screen | Primary workflow | Context and secondary interactions |
| --- | --- | --- |
| World library | Find/open/create a world | Role and archive labels, recent public activity, cross-world search, return to library |
| Workspace | Ask/Create/Change in shared threads; Play privately | Attributed messages, explicit source references, pinned revision/timeline/time, progress, editable candidates and scoped citations |
| Explore | Read/search canon and inspect sources | Structured editor entry, graph, chronology, calendars, branch origin, established-account lineage and original attribution |
| Drafts & Proposals | Stage, save, submit, review and publish | Before/after, distinct findings, effective quorum, reasoned override, restore and three-way reconciliation |
| Stories | Start or resume a private story | Definition, cast, scene, choices, manual turns, location/inventory, Sandbox label and reviewed outcome proposals |
| World Settings | Review guide/schema/calendar changes | Membership, administrative publication policy, archive/reopen and permitted inference settings |
| Account and device | Install, download and recover work | Theme, quota/usage, persistence request, export/import, synchronization, explicit local-data clearing and Administrator registry |

Keep the desktop world rail and inspector in the existing shell. At narrow widths,
use the same section destinations in a navigation drawer and focus-managed sheets.
The header and underlying canvas become inert behind modal sheets. Escape closes
the sheet and restores its invoking control. Account/device controls scroll inside
a viewport-bounded popup. Only the transcript scrolls above the reserved composer.
World, timeline, exact fictional time and revision stay visible and survive links.

## Response artifacts and navigation

Use grounded answers, entity previews, editable drafts, proposal comparisons,
bounded timelines, focused relationship views, private story scenes and source
inspectors where each serves the user's intention. Every applicable artifact shows
title/type, authority status, world/timeline/revision, provenance, primary action,
inspect/edit options and explicit loading/error/retry/save state. Keep raw JSON,
model usage and technical configuration behind advanced disclosure.

The desktop conversation takes precedence (roughly 60–70% where practical); the
world rail and optional inspector support it. Narrow screens use one working
surface and focus-managed sheets. Preserve existing hash routes, thread state,
selected context and a visible return to the originating conversation or story.

- Explore presents readable canon first, with scoped history, source links,
  graph/chronology and an Ask-about-this handoff. Graphs must be bounded and legible.
- Drafts & Proposals puts the review queue before manual editing and distinguishes
  My drafts, Needs review, Conflicts, Published and Rejected. Compare original,
  current and proposed values. Distinguish deterministic findings from AI advice,
  show the effective policy and explain unavailable actions.
- Stories offers Start/Resume/Create, scene prose, choices, freeform actions and
  disclosed cast/location/inventory. Show immutable pin and Sandbox/Canon-eligible
  mode. Outcomes enter normal proposal governance; playing alone cannot publish.
- World Settings progressively discloses reviewed guides, schemas and calendars,
  collective membership, Administrator publication policies and permitted inference
  settings. Ordinary accounts need an explanation when administration is unavailable.

Preserve complete record fields in structured edits and use independent catalogs
pinned to the inspected revision rather than a filtered wiki page. Source previews,
follow-ups and character selection retain the original scope. A saved conversation
cannot be repinned; different scope creates another thread while retaining origin.

Header triggers stay in normal layout; only their popup is positioned. Closing a
sheet removes inert state before restoring its original trigger. Verify Escape,
outside dismissal, keyboard order, actual click targets, document width and complete
composer bounds. DOM visibility and auto-scrolling clicks alone are insufficient.
The account/device panel must remain scrollable at small widths. Mobile scene and
return controls share the existing toolbar space rather than pushing content away.

## Device lifecycle

The custom `injectManifest` worker precaches only build assets and icons. Root
navigation is network-first, with an offline fallback only for transport failure.
It does not intercept API, OAuth, MCP, document or mutation requests, and HTTP
authentication refusals never become cached application success. New workers wait
for the user's update action and completion of registered local-writing saves.
See [Vite PWA update guidance](https://vite-pwa-org.netlify.app/guide/prompt-for-update).

Offline access is opt-in, per authenticated account and device. IndexedDB holds
complete selected timeline snapshots, sources/schemas/calendars/accounts, downloaded
conversation history, private stories, local writing and immutable queued requests.
Downloads retain exact revision and coverage. On missing scope, the UI reports
unavailable content rather than fetching a substitute snapshot. AI prompts can be
autosaved but are never automatically sent.

With offline writing enabled, explicit draft and manual-turn saves enter the
durable queue before delivery, including while connected. Story queue insertion,
local version, monotonic sequence and receipt commit in one transaction. Sequence
numbers preserve dependency order even when saves share a timestamp.
Foreground synchronization authenticates the same account, checks world capabilities
and archive state, acquires a renewable transactional lease and uses the unchanged
request ID/payload. A lost acknowledgement retries the same request. Stale drafts
pause for Original / Current / Proposed choices; divergent story turns and their
dependencies pause for inspection and explicit reauthoring. No Background Sync
support is required; the app must be open. See the
[Background Synchronization API](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API).

Sign-out stops new replay, clears in-memory content across tabs and hides retained
account data. Downloads are not encrypted; shared-device protection depends on the
OS/browser. The UI requests persistent storage, reports origin usage, exposes quota
failures and supports account-bound export/import. Browsers can still clear stored
data; important unsynced writing should be exported. See
[browser storage behavior](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria).

## Current source capability and limits

The source implements shared attributed conversations with immutable pins and saved
final results; SSE reports progress before a validated final result, not unrestricted
token streaming. Play/private context cannot enter shared threads. Completed results
are recovered without re-inference; running, failed or uncertain work is not replayed
automatically.

Ask/Create offers up to four named source previews, inline draft fields,
the detailed editor in the same card, generated/working comparison, explicit
refinement, stable shared-result IDs and save/review/return handoffs. Refinement uses
the existing 4,000-byte question bound and refuses oversized context before inference.
The transcript displays the authored text separately from the model context when
the API supports it. While mounted, a failed message
submission survives polling. An unchanged retry reuses the original request and
ID. Edited requests receive new IDs. A generated turn or proposal save leaves
independent manual narration and staged edits intact.

Ask recognizes common English relationship questions. It checks the first four
citations at the answer’s pin, including the endpoints of cited relationships.
A single matching name or a sole cited entity can open the graph directly.
Otherwise the user can choose a named record or search by name or ID. **Show
relationships** on an entity preview opens the same view. The user can also
search from **Relationships & timeline** without sending an AI request.

Each page shows up to four [direct published relationships](api.md#scoped-connection-traversal)
in their original direction. Filter the full neighbourhood by direction,
relationship and the other entity’s type.

“Which factions influence the Council of Ashfall?” can offer an incoming filter.
“Which factions does the Council of Ashfall influence?” can offer an outgoing
one. The shortcut recognizes active and passive questions about influence,
support, opposition, advice and backing. For example, “Which factions are
backed by the Council?” and “Which factions does the Council back?” both
ask about outgoing backing. The shortcut requires one named focus among the
scoped previews, one matching published predicate such as `back` or `backs`,
and one type label matching the noun or its simple plural.
The initial graph shows both directions. Selecting the shortcut applies all
three filters. Adjust or clear them without asking again. Ambiguous matches,
other verbs and manually selected entities retain the ordinary filter controls.

Select an endpoint to move the focus, a predicate to inspect the edge, or a
source to read its evidence. **Previous focus** restores the prior page and
filters. **Open in Explore** opens the selected entity at the same pin.
**Back to conversation** restores the mounted answer and selection. The separate
workspace overview still loads up to 500 records independently of Explore filters.
An offline device can derive focused pages from a complete download at that pin.
With offline writing enabled, **Keep view on this device** stores the selection,
filters, page and previous focuses for that saved answer. After reloading, open
its relationship view and choose **Resume saved view**. A bookmark uses the
original scope and still requires authorized records or a matching download.

**Preview consequences** is available on working proposals and staged manual
edits when the world advertises `changePreview`. Opening the panel sends the edits
for a [read-only check](api.md#draft-comparison). It updates as edits change.
The panel distinguishes published fields, proposed values, dependency links,
out-of-scope edits, stale revisions and validation failures. For an inline save
with a complete open preview, it compares the server’s saved diff to the preview.
The proposal review remains available if reading the comparison fails.

With offline writing enabled, editing a proposal in a saved conversation
updates a recovery copy of the operations, proposal reason and unfinished
record fields. Wait for **Recovery copy saved on this device** before leaving.
Temporary conversations can still be lost. A storage error leaves the working
text open to copy.

Each open editor has its own copy, scoped to account, world, conversation,
answer, revision, timeline and exact time. After a reload, open the same answer
and choose **Restore working edits**. This replaces the working fields without
calling AI or sending a proposal. For unfinished fields, choose **Resume
detailed edits** to reopen the form in its original context. Apply the fields
before saving, refining or keeping a version. **Continue without these fields**
leaves the previous recovery copy available. Unapplied fields stay out of
private sync and single-version exports.

**Discard recovery copy** asks for confirmation
and refuses to delete a copy changed by another tab. Older recovery copies stay
available until discarded or cleared with account data.

Choose **Keep version on this device** to preserve a specific edit for later
comparison or transfer. **Compare with working edits** shows changed fields
and reasons side by side, in edit order. It works locally for device copies,
recovery copies and loaded private versions. It compares applied edits only
and leaves your working draft unchanged. Kept versions and proposal receipts have separate
controls. A full device export includes recovery copies. A single-version
export contains only the chosen kept version.

An explicit inline proposal save associates the device queue receipt with the
same answer. After reload, users can inspect pending delivery or open a synced
proposal and return to the original conversation. A fresh proposal requires
a separate action. Dismissing a receipt removes its device link. Versions and
receipts follow account-bound export, import, sign-out and device clearing.
These links are local to this browser. Other members see ordinary saved
conversation results and authorized proposals. Private play and temporary
conversations have no shared candidate history.

The structured editor can [stage a document passage](../documents.md#proposing-a-source-from-a-document)
as a reported source. Select text in the private working copy or paste an
exact passage. The draft contains the chosen passage, title and file digest.
Only the staged source enters the normal device and proposal workflow.
Reopening the original requires another authenticated document read.

### Moving a draft between devices

1. Enable offline writing. Open a saved conversation result and choose
   **Keep version on this device**. Under **Device versions**, export the
   version you want. Keep the JSON file private. It includes your account,
   original answer identifiers, scope, edits, reason and timestamp in plain text.
2. On the second device, sign in to the same account, enable offline writing
   and open the same saved answer. Choose **Import a version for this answer**.
   The account, world, conversation, result, revision, timeline and exact time
   must match. Importing the same version twice leaves one copy. Conflicting
   edits under an existing version ID are refused.
3. Review the imported version and choose **Restore** to replace the current
   working edits. Preview the changes before saving. The server still checks
   current authority and the original revision when you save.

This file excludes private sessions, other versions, queued requests and
proposal receipts. Import never submits a change, starts inference or replaces
the shared answer. The account menu's **Export all local writing** makes a
broader backup that includes queued work. Keep those files private too.
Sign-out locks browser copies. Clearing local data removes them. Neither action
can revoke downloaded files. Use files from your own trusted devices only.

### Private version sync

With offline writing enabled, open **Device versions** on a saved proposal
answer. **View private versions without uploading** lets you compare, restore
or delete existing server copies while sync is off. **Hide private versions**
closes this view. Neither choice changes your upload preference.

Choose **Enable private sync for this answer** on each device where
you want it. This sends existing and future kept versions for that answer.
The choice is specific to this account and browser. Importing a backup does
not grant consent. Automatic recovery copies, proposal receipts and private
play stay out of sync.

Open the same answer or choose **Refresh private versions** to see your
versions on another device. The app also checks when the window regains focus
or connectivity returns. Concurrent edits remain separate. **Restore private
version** brings the edits into the working copy for review. Save a proposal
separately to submit anything. If the same identifier has different edits,
keep a new version to give those edits their own identifier.

Only the author can access a server copy, and only with current world
membership. **Turn off private sync** stops further sync here. Server copies
remain until you choose **Delete server version**. Deletion removes the live
text and leaves an identifier to prevent an offline retry from recreating it.
Older backups, local copies and exported files can still contain the text.
Clearing this device also clears its sync choices.

## Behavioral acceptance journeys

### Journey 1 — Understand a world in conversation

**Starting point:** Reader opens The Shattered Empire, primary timeline, published revision 128.

**User:** "Why did House Veyr abandon Ashfall?"

**Expected UI:** The workspace answers in readable prose with linked/clickable sources and explicitly distinguishes witnessed accounts from inferred motives. A compact House Veyr card offers Open, Show relationships and Ask about this. The current timeline and revision remain visible. Following a citation opens a source inspector pinned to revision 128; returning preserves the question and answer.

**Avoid:** An unsourced answer; a full table of entities; a generic link to a separate wiki search with no retained context.

**Acceptance:** The sources resolve in the same world and scope; absent evidence produces honest uncertainty; readers cannot mutate canon.
### Journey 2 — Co-create a character without losing the draft

**User:** "Create a young diplomat from House Veyr who secretly supports its enemies."

**Expected UI:** The assistant produces an editable draft with proposed name, description, motivations, key facts and relevant relationships. The user can say "Make her older and have her loyalty be to Ashfall rather than the rival house" and the same working artefact is updated or a clear candidate revision is presented for review. The draft remains conspicuously noncanonical. An author can save it and enter the existing change-set review process; a reader can suggest where permissions allow.

**Avoid:** A long AI paragraph followed only by "Copy" or "Open editor"; silently inserting canonical entities; losing edits when opening a related entity.

**Acceptance:** Generated claims are not shown as published, validation is distinct from AI commentary, and save/refresh guarantees match real persistence capabilities.
### Journey 3 — Propose a consequential change

**User:** "Actually, King Aldric survived the Battle of Ashfall."

**Expected UI:** The assistant treats this as ambiguous until the user confirms they mean to propose a canon change rather than discuss an alternative scenario. The proposal explains affected death, succession, burial and chronology facts with human-readable original/proposed comparisons and cited dependencies. It explicitly separates hard rule violations from uncertain narrative implications. The user can adjust the proposed operations before review. Publication invokes the existing server-side approval/quorum, revision and atomicity rules.

**Avoid:** Flipping a deceased field directly; showing a green "success" state before publication; treating a historical established account as freely editable.

**Acceptance:** Stale revision or missing authority has a recoverable path and never bypasses publication safeguards.
### Journey 4 — Explore relationships visually

**User:** "Show me which factions influence the Council of Ashfall."

**Expected UI**

The answer shows a focused relationship view with named edges and supporting
sources. When the named entity, predicate and type are unambiguous, the user
can select the suggested incoming filter and see which factions influence the
Council. Clearing it restores outgoing relationships. The user can inspect a
faction, explore its neighbours or open Explore. **Back to conversation**
restores the original task and selection.

**Avoid:** Unbounded node hairballs, unlabeled edges, or a graph disconnected from sources.

**Acceptance:** Relationships respect world, timeline, revision and permission scope.
### Journey 5 — Play, resume, and propose an outcome

**User:** "Start an adventure as a courier entering Ashfall during the siege."

**Expected UI:** The story begins as an immersive narrative scene with choices and a freeform action, along with subtle cast/location/session context and explicit private/provisional status. A saved session can be resumed with its actual version and pinned canon context. At a meaningful outcome, the user can review candidate changes and submit them through ordinary proposal governance. Nothing played is canon by default.

**Avoid:** A standalone chat pretending its turns are durable; silently treating narrated events as official history; exposing private sessions in world activity.

**Acceptance:** Turn version conflicts and offline limitations are visible, with retries preserving user-authored text.
### Journey 6 — Recover gracefully when the backend cannot do it

**Scenario:** The user refreshes a conversation or goes offline during drafting.

**Expected UI:** Previously committed story and proposal state is still available according to the API; ephemeral chat is not misrepresented as server-persistent. Local draft/offline status is explicitly labeled and governed by the PWA offline contract. The UI offers export/recovery when supported and does not automatically invoke a paid AI endpoint after reconnecting.

**Avoid:** Fake saved indicators, unconditional "Resume chat" claims, or silently replaying an approval/publication request.

**Acceptance:** Actual online/offline identity, pinned revisions, saved versus device-local state and reconciliation semantics are tested distinctly.
### Cross-journey visual verification

For each journey, verify desktop at 1440px and responsive states at 1024px, 768px, 390px and 320px in both themes. Verify keyboard and focus order, visible status text, bounded scrolling, the composer remaining reachable, error recovery and accessible action names. Use real Android keyboard evidence before claiming Android acceptance.
### Evidence template

For each test record: journey; source revision/commit; API versus fixture; viewport/device; screenshots before/action/after; successful assertions; known blocked behaviours; canonical state before/after; and whether the result is source-only, local integration, or deployed evidence.

## Feature decision and release checks

Before changing a feature, state its user intention, direct path to a manipulable
result, authoritative/provisional boundary, real supporting API, persistence across
navigation/failure/refresh and keyboard/narrow-screen behavior. If users must start
over or the API cannot support the claimed outcome, rendering is not completion.

Require both themes at 320, 390, 768, 1024 and 1440px, plus reduced-height desktop,
comfortable actual hit targets, contained scrolling and reachable composer. Respect
reduced motion, accessible names and visible focus. Use exact accessible combobox
names for the world picker; a partial Open-world label can match Reopen-world options.
Keep shared IDs stable and never weaken pin, privacy, quorum or conflict checks to
make a visual journey pass.

Test real worker/offline restart, transactional ordering and account-bound replay,
lease ownership, quota failure, export/import, sign-out and update survival. Real
Android installation/window/keyboard/dictation/TalkBack, production Google sessions,
live model quality and large-world performance require separate evidence. Desktop
Chromium resizing is not Android acceptance; iOS is a subsequent release gate.
See [testing](../testing.md) and the retained [screenshots](screenshots/ux-2026-10-26/README.md).
