import { useCallback, useEffect, useRef, useState } from "react";
import { candidateKey } from "./worldOffline.js";
import WorldCandidateVersions from "./WorldCandidateVersions.jsx";
import WorldChangePreview from "./WorldChangePreview.jsx";
import WorldRelationships from "./WorldRelationships.jsx";
import WorldDraftArtifact from "./WorldDraftArtifact.jsx";
import { Findings } from "./WorldFindings.jsx";
import {
  citationScope,
  humanLabel,
  pinParams,
  relationshipFilterHint,
  relationshipWords,
} from "./worldWorkspace.js";

export function RecordSummary({ record }) {
  if (!record) return <p>Absent</p>;
  return (
    <>
      <h4>{record.label || record.id}</h4>
      <p>
        {humanLabel(record.kind)}
        {record.type ? ` · ${record.type}` : ""}
      </p>
      {record.synopsis && <p className="wb-prose">{record.synopsis}</p>}
      {record.worldGuide && (
        <section>
          <h5>World guide</h5>
          <p className="wb-prose">{record.worldGuide}</p>
        </section>
      )}
      {record.styleGuide && (
        <section>
          <h5>Style guide</h5>
          <p className="wb-prose">{record.styleGuide}</p>
        </section>
      )}
      {record.attributes?.description && (
        <p className="wb-prose">{record.attributes.description}</p>
      )}
      <dl className="wb-facts">
        {Object.entries(record.attributes || {})
          .filter(([key]) => key !== "description")
          .map(([key, value]) => (
            <div key={key}>
              <dt>{humanLabel(key)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      <dl className="wb-facts">
        {Object.entries(record)
          .filter(
            ([key]) =>
              ![
                "id",
                "kind",
                "label",
                "attributes",
                "fields",
                "relations",
                "calendar",
                "synopsis",
                "worldGuide",
                "styleGuide",
              ].includes(key),
          )
          .map(([key, value]) => (
            <div key={key}>
              <dt>{humanLabel(key)}</dt>
              <dd>
                {typeof value === "object"
                  ? JSON.stringify(value)
                  : String(value)}
              </dd>
            </div>
          ))}
      </dl>
      <details>
        <summary>Complete record</summary>
        <pre>{JSON.stringify(record, null, 2)}</pre>
      </details>
    </>
  );
}
export function OperationCards({ operations = [] }) {
  return (
    <div className="wb-operations">
      {operations.map((op, i) => (
        <article key={`${op.id || op.record?.id}-${i}`}>
          <span className="wb-status">
            Draft · {op.action === "delete" ? "Remove" : "Update"}{" "}
            {op.record?.label || op.id || op.record?.id}
          </span>
          {op.record && <RecordSummary record={op.record} />}
        </article>
      ))}
    </div>
  );
}

function readPinnedRecord(api, path, scope, id) {
  const params = pinParams(scope);
  return api(`${path}/records/${encodeURIComponent(id)}?${params}`).then(
    ({ record }) => {
      if (!record || record.id !== id)
        throw Error("Record unavailable at this pin.");
      return record;
    },
  );
}

function SourcePreview({ api, path, scope, onInspect, onResolve, onFocus }) {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    readPinnedRecord(api, path, scope, scope.id)
      .then((record) => {
        if (!active) return;
        setRecord(record);
        onResolve?.(scope.id, record);
      })
      .catch((e) => {
        if (!active) return;
        setError(e.message);
        onResolve?.(scope.id, null);
      });
    return () => {
      active = false;
    };
  }, [
    api,
    path,
    scope.id,
    scope.revision,
    scope.timeline,
    scope.at,
    onResolve,
  ]);
  return (
    <article className="wb-source-preview">
      {record ? (
        <>
          <span className="wb-status">
            Published canon · {humanLabel(record.kind)}
          </span>
          <h4>{record.label || record.id}</h4>
          <p className="wb-prose">
            {record.synopsis || record.attributes?.description}
          </p>
          {record.evidenceStatus && (
            <p>Evidence: {humanLabel(record.evidenceStatus)}</p>
          )}
        </>
      ) : (
        <p>
          {error
            ? `Source preview unavailable: ${error}`
            : "Loading published source…"}
        </p>
      )}
      <button
        onClick={() => onInspect(scope)}
        aria-label={`Open source · ${scope.id}`}
      >
        Open source <span aria-hidden="true">→</span>
      </button>
      {onFocus && record?.kind === "entity" && (
        <button onClick={(e) => onFocus(record.id, e.currentTarget)}>
          Show relationships
        </button>
      )}
    </article>
  );
}

// Use only the submitted question and pinned canon previews. Model prose is
// neither a record identifier nor evidence of a relationship.
function AnswerSources({ message, api, path, onInspect, onExplore, bookmark }) {
  const { result, scope, question } = message;
  const [previews, setPreviews] = useState(new Map());
  const [view, setView] = useState({});
  const opener = useRef(null);
  const reopen = useRef(null);
  function open(id, button) {
    opener.current = button;
    setView((old) => ({ id, selection: (old.selection || 0) + 1 }));
  }
  useEffect(() => {
    if (view.closed) (opener.current ?? reopen.current)?.focus();
  }, [view.closed]);
  const resolve = useCallback((id, record) => {
    setPreviews((old) => new Map(old).set(id, record));
  }, []);
  const sources = (result.citations || []).map((c) => {
    const pin = citationScope(c, scope.worldId);
    if (!pin) return null;
    return scope.at != null && scope.at !== "" ? { ...pin, at: scope.at } : pin;
  });
  const samePin = (pin) =>
    pin?.revision === scope.revision && pin.timeline === scope.timeline;
  const ask = result.workflow === "canon_query";
  const hint = ask && relationshipFilterHint(question);
  const automatic =
    ask &&
    api &&
    (Boolean(hint) ||
      /\b(relationships?|connections?|related|connected|influences?|allies|allied|rivals?|enemies|alliances?)\b/i.test(
        question,
      ));
  const cited = new Set(
    sources
      .slice(0, 4)
      .filter(samePin)
      .map((pin) => pin.id),
  );
  const ready = [...cited].every((id) => previews.has(id));
  // A citation may be the edge itself. Fetch only its two endpoints, once
  // the preview reads settle, and never walk a second hop automatically.
  const ids = new Set(cited);
  for (const id of cited) {
    const r = previews.get(id);
    if (r?.kind === "relationship") {
      ids.add(r.subject);
      ids.add(r.target);
    }
  }
  const missing = ready ? [...ids].filter((id) => id && !previews.has(id)) : [];
  const pending = JSON.stringify(missing);
  const { revision, timeline, at } = scope;
  useEffect(() => {
    if (!automatic || pending === "[]") return;
    let active = true;
    const reads = JSON.parse(pending).map(async (id) => [
      id,
      await readPinnedRecord(api, path, { revision, timeline, at }, id).catch(
        () => null,
      ),
    ]);
    Promise.all(reads).then((entries) => {
      if (active) setPreviews((old) => new Map([...old, ...entries]));
    });
    return () => {
      active = false;
    };
  }, [automatic, api, path, revision, timeline, at, pending]);
  const entities = [...ids]
    .map((id) => previews.get(id))
    .filter((r) => r?.kind === "entity");
  const prompt = ` ${relationshipWords(question)} `;
  const named = entities.filter(
    (r) => r.label && prompt.includes(` ${relationshipWords(r.label)} `),
  );
  const suggested =
    named.length === 1
      ? named[0]
      : entities.length === 1 && cited.has(entities[0].id)
        ? entities[0]
        : null;
  const show =
    !view.closed && (view.id || (automatic && ready && !missing.length));
  return (
    <>
      {show && (
        <WorldRelationships
          key={view.selection ?? 0}
          focusOnOpen={!!view.selection}
          bookmark={bookmark}
          api={api}
          path={path}
          scope={scope}
          initialId={view.id ?? suggested?.id}
          filterHint={!view.id && named.length === 1 ? hint : undefined}
          choices={entities}
          onInspect={onInspect}
          onExplore={onExplore}
          onClose={() => setView({ closed: true })}
        />
      )}
      {automatic && view.closed && (
        <button ref={reopen} onClick={() => open()}>
          Reopen relationships
        </button>
      )}
      <details open={result.workflow !== "canon_proposal"}>
        <summary>Published sources · {sources.length}</summary>
        <div className="wb-chips" aria-label="Published sources">
          {sources.map((pin, index) => {
            const c = result.citations[index];
            if (!pin) return <span key={c}>Source unavailable</span>;
            const selectable = ask && samePin(pin);
            return api && index < 4 ? (
              <SourcePreview
                key={c}
                api={api}
                path={path}
                scope={pin}
                onInspect={onInspect}
                onResolve={selectable && automatic ? resolve : undefined}
                onFocus={selectable ? open : undefined}
              />
            ) : (
              <button key={c} onClick={() => onInspect(pin)}>
                Open source · {pin.id}
              </button>
            );
          })}
        </div>
      </details>
    </>
  );
}

export default function WorldResponse({
  message,
  api,
  path,
  canEdit,
  changePreview,
  privateDrafts,
  conversationId,
  library,
  archived,
  session,
  onInspect,
  onExplore,
  onEdit,
  onPropose,
  onSaveTurn,
  onPremise,
  onChoice,
  onRefine,
  onReviewProposal,
}) {
  const result = message.result;
  const [text, setText] = useState(result.answer || "");
  const [reason, setReason] = useState("");
  const [operations, setOperations] = useState(() =>
    structuredClone(result.operations || []),
  );
  const [detail, setDetail] = useState();
  const [editorOpen, setEditing] = useState(false);
  const editing = editorOpen || !!detail;
  const [receipt, setReceipt] = useState(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState("");
  const retry = useRef(null);
  async function act(kind, action) {
    setBusy(true);
    setError("");
    const signature = JSON.stringify({ kind, text, reason, operations });
    if (retry.current?.signature !== signature)
      retry.current = { signature, id: crypto.randomUUID() };
    try {
      const value = await action(retry.current.id);
      setReceipt(value || null);
      setSaved(kind);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const proposal = result.workflow === "canon_proposal";
  const name =
    proposal && conversationId && message.id && library
      ? candidateKey(path, conversationId, message.id, message.scope)
      : undefined;
  const history = name && library.entries?.get(name);
  const [separate, setSeparate] = useState(false);
  const linked = history?.proposals.some((item) =>
    ["synced", "queued", "sign-in"].includes(item.status),
  );
  const synced = history?.proposals.find(
    (item) => item.id === receipt?.id && item.status === "synced",
  );
  const localReceipt = receipt?.local && !synced;
  const needsChoice = linked && !separate && !saved;
  function restoreCandidate(version) {
    setDetail(version.detail);
    setOperations(structuredClone(version.operations));
    setReason(version.reason);
    setReceipt(null);
    setSaved("");
    setError("");
    retry.current = null;
    setSeparate(!version.recovery);
  }
  const story = result.workflow === "story_turn";
  const narrative = result.workflow === "narrative_generate";
  const staleSession =
    story &&
    (session?.id !== result.sessionId ||
      session?.version !== result.sessionVersion);
  return (
    <article className="wb-response" aria-label={`${message.intent} response`}>
      <header>
        <span className="wb-status">
          {proposal || narrative
            ? "Draft · noncanonical"
            : story
              ? "Provisional story candidate"
              : "AI interpretation · check published sources"}
        </span>
        <span>
          Revision {result.baseRevision} · {message.scope.timeline}
          {message.scope.at != null && message.scope.at !== ""
            ? ` · time ${message.scope.at}`
            : ""}
        </span>
      </header>
      <p className="wb-prose">{result.answer}</p>
      {!!result.establishedAccounts?.length && (
        <details>
          <summary>Effective established accounts in this scope</summary>
          <p>
            These published synopses take precedence over conflicting reports.
            Interpretation remains open.
          </p>
          {result.establishedAccounts.map((e) => (
            <article key={e.id}>
              <RecordSummary record={e.record} />
              <button
                onClick={() =>
                  onInspect({
                    worldId: e.worldId,
                    revision: e.revision,
                    timeline: e.timeline,
                    at: message.scope.at ?? "",
                    id: e.record.id,
                  })
                }
              >
                Inspect established citation · {e.record.label}
              </button>
            </article>
          ))}
        </details>
      )}
      {result.unknown && (
        <p role="note">Uncertainty: this is not established in canon.</p>
      )}
      {result.evidenceScope?.coverage === "selected_records" && (
        <p className="wb-muted">
          Based on {result.evidenceScope.evidenceCount} selected canon records
          out of {result.evidenceScope.canonRecordCount}. Other canon may affect
          this answer; this is not a whole-world consistency check.
        </p>
      )}
      {!result.citations?.length && (
        <p className="wb-muted">No published sources returned.</p>
      )}
      <AnswerSources
        bookmark={
          conversationId && library && message.id
            ? `${path}/relationship-view/${JSON.stringify([conversationId, message.id, message.scope.revision, message.scope.timeline, String(message.scope.at ?? "")])}`
            : undefined
        }
        message={message}
        api={api}
        path={path}
        onInspect={onInspect}
        onExplore={onExplore}
      />
      {result.workflow === "consistency_check" && (
        <Findings result={result} at={message.scope.at} onInspect={onInspect} />
      )}
      {message.refinement && (
        <details>
          <summary>Compare with the draft you refined</summary>
          <p>
            Both versions are unapproved. The earlier working draft has not been
            replaced.
          </p>
          <h4>Previous working draft</h4>
          <OperationCards operations={message.refinement.operations} />
          <h4>New candidate</h4>
          <OperationCards operations={result.operations} />
        </details>
      )}
      {proposal && canEdit && !saved ? (
        <WorldDraftArtifact
          operations={operations}
          original={result.operations || []}
          recoverable={!!name && !!library.entries}
          onChange={setOperations}
          api={api}
          path={path}
          scope={{ ...message.scope, revision: result.baseRevision }}
          disabled={busy || archived}
          onEditing={setEditing}
          detail={detail}
          onDetail={setDetail}
        />
      ) : (
        <OperationCards
          operations={proposal ? operations : result.operations}
        />
      )}
      {proposal && canEdit && changePreview && operations.length > 0 && (
        <WorldChangePreview
          api={api}
          path={path}
          operations={operations}
          scope={{ ...message.scope, revision: result.baseRevision }}
          onInspect={onInspect}
          savedId={receipt?.id}
          local={localReceipt}
        />
      )}
      {name &&
        canEdit &&
        (library.error ? (
          <p role="alert">Device versions unavailable. {library.error}</p>
        ) : library.loading ? (
          <p role="status">Checking device versions…</p>
        ) : (
          <WorldCandidateVersions
            key={JSON.stringify([library.account, name])}
            account={library.account}
            name={name}
            original={result.operations || []}
            {...history}
            detail={detail}
            sync={
              privateDrafts && message.id.endsWith("-result")
                ? {
                    api,
                    route: `${path}/conversations/${conversationId}/messages/${message.id.slice(0, -7)}/versions`,
                    scope: message.scope,
                  }
                : undefined
            }
            saved={saved}
            operations={operations}
            reason={reason}
            disabled={busy || editing || archived}
            onReview={onReviewProposal}
            onRestore={restoreCandidate}
          />
        ))}
      {error && <p role="alert">{error}</p>}
      {saved && (
        <p role="status">
          {saved === "proposal"
            ? localReceipt
              ? "Saved on this device · check device sync status. Canon is unchanged."
              : "Draft saved. Open Drafts & Proposals to submit for human review."
            : receipt?.local
              ? "Turn saved on this device · check device sync status. Canon is unchanged."
              : "Turn saved as private session state. Canon is unchanged."}
        </p>
      )}
      {saved === "proposal" &&
        !receipt?.local &&
        receipt?.id &&
        onReviewProposal && (
          <button onClick={() => onReviewProposal(receipt.id)}>
            Continue to proposal review
          </button>
        )}
      {!saved && (proposal || story || narrative) && (
        <fieldset disabled={busy || archived} className="wb-response-actions">
          <legend>Next steps</legend>
          {proposal && canEdit && (
            <>
              <label>
                Proposal reason
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  maxLength={2000}
                />
              </label>
              {needsChoice ? (
                <button disabled={editing} onClick={() => setSeparate(true)}>
                  Prepare a separate proposal
                </button>
              ) : (
                <button
                  disabled={
                    editing ||
                    !operations.length ||
                    !reason.trim() ||
                    (name && library.loading)
                  }
                  onClick={() =>
                    act("proposal", (id) =>
                      onPropose({ ...result, operations }, reason, id, name),
                    )
                  }
                >
                  Save AI candidate as draft
                </button>
              )}
              <button
                disabled={editing || !operations.length}
                onClick={() =>
                  onEdit({ ...result, operations, at: message.scope.at })
                }
              >
                Edit draft in structured editor
              </button>
              {onRefine && (
                <button
                  disabled={editing || !operations.length}
                  onClick={() =>
                    onRefine({
                      ...result,
                      operations: structuredClone(operations),
                    })
                  }
                >
                  Refine this draft with AI
                </button>
              )}
              <p>
                AI suggestions are not validation. Saving creates a draft;
                deterministic checks, human review and publication remain
                separate.
              </p>
            </>
          )}
          {proposal && !canEdit && (
            <p>Your world role cannot save canon proposals.</p>
          )}
          {(story || narrative) && (
            <label>
              Edit draft narration
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={16000}
              />
            </label>
          )}
          {narrative && (
            <button
              disabled={!text.trim()}
              onClick={() =>
                onPremise({
                  text,
                  revision: result.baseRevision,
                  timeline: message.scope.timeline,
                })
              }
            >
              Use as a private story premise
            </button>
          )}
          {story && (
            <>
              <button
                disabled={staleSession || !text.trim()}
                onClick={() =>
                  act("turn", (id) =>
                    onSaveTurn({ ...result, answer: text }, id),
                  )
                }
              >
                Save candidate as provisional turn
              </button>
              {staleSession && !saved && (
                <p>
                  This candidate belongs to an earlier or different story turn.
                  Generate again from the resumed session.
                </p>
              )}
            </>
          )}
        </fieldset>
      )}
      {story &&
        saved &&
        result.choices?.map((choice) => (
          <button key={choice.id} onClick={() => onChoice(choice.direction)}>
            {choice.label}
          </button>
        ))}
      {result.memorySummary && (
        <details>
          <summary>Proposed session memory</summary>
          <p>{result.memorySummary}</p>
        </details>
      )}
      <details>
        <summary>Generation details</summary>
        <p>Model: {result.model || "not reported"}</p>
        {result.provenance && (
          <>
            <p>Request: {result.provenance.requestId}</p>
            <p>Duration: {result.provenance.latencyMs} ms</p>
            {result.provenance.accountingStatus ? (
              <p>
                {result.provenance.accountingStatus === "local"
                  ? "Local inference · no usage charge"
                  : result.provenance.accountingStatus === "not_requested"
                    ? "No model inference was needed"
                    : result.provenance.accountingStatus === "estimated"
                      ? `Estimated cloud cost: $${((result.provenance.estimatedMicros || 0) / 1000000).toFixed(6)} USD`
                      : "Cloud accounting pending or uncertain; reservation retained"}
                {result.provenance.profile && ` · ${result.provenance.profile}`}
              </p>
            ) : (
              <p>
                Budget allocated:{" "}
                {(result.provenance.allocatedMicros / 1000000).toFixed(6)}{" "}
                {result.provenance.currency}. This is an allowance, not an
                invoice.
              </p>
            )}
          </>
        )}
      </details>
    </article>
  );
}
