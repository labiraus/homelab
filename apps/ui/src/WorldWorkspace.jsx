import { createPortal } from "react-dom";
import { useEffect, useRef, useState, useMemo } from "react";
import WorldResponse from "./WorldResponse.jsx";
import { RecordSummary } from "./WorldResponse.jsx";
import WorldGenerations from "./WorldGenerations.jsx";
import useLocalWriting from "./useLocalWriting.js";
import { parseWorldJSON } from "./worldTicks.js";
import WorldViews from "./WorldViews.jsx";
import { useCandidateLibrary } from "./WorldCandidateVersions.jsx";
import WorldRelationships from "./WorldRelationships.jsx";
import {
  conversationQuestion,
  detectIntent,
  workflows,
  worldHref,
  pinParams,
} from "./worldWorkspace.js";

function PinnedViews({ api, path, pin, onInspect, onExplore }) {
  const [page, setPage] = useState(null);
  const [error, setError] = useState("");
  const params = pinParams(pin, { limit: "500" });
  const url = `${path}/canon?${params}`;
  useEffect(() => {
    let active = true;
    api(url)
      .then((value) => {
        if (active) setPage(value);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [url, api]);
  if (error) return <p role="alert">{error}</p>;
  if (!page) return <p role="status">Loading published records…</p>;
  return (
    <div
      onClick={(e) => {
        const link = e.target.closest('a[href^="#canon-"]');
        if (!link) return;
        e.preventDefault();
        e.stopPropagation();
        onInspect({ ...pin, id: link.getAttribute("href").slice(7) });
      }}
    >
      <WorldRelationships
        api={api}
        path={path}
        scope={pin}
        onInspect={onInspect}
        onExplore={onExplore}
      />
      <WorldViews
        records={page.records}
        total={page.total}
        calendar={page.calendar}
        scope={{ ...pin, at: String(pin.at ?? ""), query: "" }}
      />
    </div>
  );
}

export default function WorldWorkspace({
  api,
  email,
  path,
  historyHost,
  pinHost,
  linkedConversation,
  onConversation,
  scope,
  canon,
  canEdit,
  session,
  prompt,
  references,
  onRemoveReference,
  onInspect,
  onEdit,
  onPropose,
  onReviewProposal,
  onSaveTurn,
  onPremise,
  onStories,
  onExplore,
  onReviewStory,
}) {
  const [threads, setThreads] = useState([
    { id: crypto.randomUUID(), title: "New conversation", messages: [] },
  ]);
  const [selected, setSelected] = useState(threads[0].id);
  const [question, setQuestion] = useState(""),
    [intent, setIntent] = useState("auto");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [clarify, setClarify] = useState(false);
  const [progress, setProgress] = useState("");
  const [visuals, setVisuals] = useState(false);
  const [refinement, setRefinement] = useState(null);
  const controller = useRef(null),
    composer = useRef(null),
    log = useRef(null);
  const follow = useRef(true);
  const failed = useRef(null);
  const retry = useRef(null);
  const drafts = useRef(new Map());
  const loads = useRef(new Map());
  function selectThread(id) {
    if (selected === id) return;
    drafts.current.set(selected, { question, intent });
    const draft = drafts.current.get(id);
    setQuestion(draft?.question || "");
    setIntent(draft?.intent || "auto");
    setClarify(false);
    setError("");
    retry.current = null;
    failed.current = null;
    follow.current = true;
    setSelected(id);
  }
  const thread = threads.find((t) => t.id === selected) || threads[0];
  const shared = !!canon.world.capabilities?.conversations;
  const library = useCandidateLibrary(path, email);
  const writing = useMemo(() => ({ question, intent }), [question, intent]);
  const { localSaved, localError } = useLocalWriting(
    `${path}/composer`,
    writing,
    (v) => {
      setQuestion(v.question || "");
      setIntent(v.intent || "auto");
    },
  );
  async function loadThread(c) {
    const load = Symbol();
    loads.current.set(c.id, load);
    const rows = [];
    let page;
    do {
      page = await api(
        `${path}/conversations/${c.id}/messages?offset=${rows.length}`,
      );
      rows.push(...page);
    } while (page.length === 100);
    if (loads.current.get(c.id) !== load) return;
    const messages = rows.flatMap((m) => {
      const input = m.request;
      const pin = {
        worldId: scope.worldId,
        revision: input.revision,
        timeline: input.timeline,
        at: input.at == null ? undefined : String(input.at),
      };
      return [
        {
          id: m.id,
          role: "user",
          actor: m.actor,
          text: input.text ?? input.question,
          intent:
            input.intent ??
            Object.keys(workflows).find((k) => workflows[k] === input.workflow),
          scope: pin,
          status: m.status,
        },
        ...(m.result
          ? [
              {
                id: `${m.id}-result`,
                role: "assistant",
                intent:
                  input.intent ??
                  Object.keys(workflows).find(
                    (k) => workflows[k] === input.workflow,
                  ),
                text: m.result.answer,
                question: input.text ?? input.question,
                scope: pin,
                result: {
                  ...m.result,
                  workflow: input.workflow,
                  timeline: input.timeline,
                },
              },
            ]
          : []),
      ];
    });
    setThreads((old) =>
      old.map((t) =>
        t.id === c.id
          ? {
              ...t,
              messages: messages
                .map((m) => {
                  const old = t.messages.find(
                    (previous) => previous.id === m.id,
                  );
                  return {
                    ...m,
                    ...(old?.refinement ? { refinement: old.refinement } : {}),
                    ...(old?.role === "user" ? { text: old.text } : {}),
                  };
                })
                .concat(
                  t.messages.filter(
                    (m) =>
                      m.pending && !messages.some((saved) => saved.id === m.id),
                  ),
                ),
              saved: true,
              scope: {
                worldId: scope.worldId,
                revision: c.revision ?? t.scope?.revision,
                timeline: c.timeline ?? t.scope?.timeline,
                at: c.at == null ? t.scope?.at : String(c.at),
              },
            }
          : t,
      ),
    );
  }
  useEffect(() => {
    if (!shared) return;
    let active = true;
    const load = async () => {
      const rows = [];
      let page;
      do {
        page = await api(`${path}/conversations?offset=${rows.length}`);
        rows.push(...page);
      } while (page.length === 100);
      if (!active) return;
      setThreads((old) => [
        ...old.filter((t) => !rows.some((c) => c.id === t.id)),
        ...rows.map((c) => ({
          ...c,
          saved: true,
          // The initial list may arrive after the first send.
          messages: old.find((t) => t.id === c.id)?.messages ?? [],
          scope: {
            worldId: scope.worldId,
            revision: c.revision,
            timeline: c.timeline,
            at: c.at == null ? undefined : String(c.at),
          },
        })),
      ]);
    };
    void load().catch((e) => setError(e.message));
    return () => {
      active = false;
    };
  }, [path, shared]);
  const linked = threads.find((t) => t.saved && t.id === linkedConversation);
  useEffect(() => {
    if (!shared || !linked || linked.id === selected) return;
    selectThread(linked.id);
    void loadThread(linked).catch((e) => setError(e.message));
  }, [shared, linked?.id]);
  useEffect(() => {
    if (!shared || !thread.saved || busy) return;
    const timer = setInterval(
      () => void loadThread(thread).catch((e) => setError(e.message)),
      5000,
    );
    return () => clearInterval(timer);
  }, [shared, selected, thread.saved, busy]);
  async function streamResult(route, signal) {
    const response = await fetch(
      `${import.meta.env.VITE_API_BASE_URL ?? ""}/api/worlds${route}`,
      {
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal,
      },
    );
    if (!response.ok)
      throw Error(
        (await response.json()).error || "Could not start generation.",
      );
    const reader = response.body.getReader(),
      decoder = new TextDecoder();
    let buffer = "",
      result;
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
      let end;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const event = block.match(/^event: (.+)$/m)?.[1],
          raw = block.match(/^data: (.+)$/m)?.[1];
        if (!raw) continue;
        const payload = parseWorldJSON(raw);
        if (event === "progress") setProgress(payload.message);
        if (event === "error") throw Error(payload.error);
        if (event === "result") result = payload;
      }
      if (done) break;
    }
    if (!result)
      throw Error(
        "Connection ended before a validated result. Refresh the saved conversation to recover it.",
      );
    return result;
  }
  const resolved = intent === "auto" ? detectIntent(question) : intent;
  const workflow = workflows[resolved] || "canon_query";
  const appliedScope =
    resolved === "play" && session
      ? {
          ...scope,
          revision: session.pinnedRevision,
          timeline: session.timeline,
          at: "",
        }
      : thread.scope || scope;
  const scopedReferences = references.filter(
    (r) =>
      r.worldId === appliedScope.worldId &&
      r.revision === appliedScope.revision &&
      r.timeline === appliedScope.timeline &&
      String(r.at ?? "") === String(appliedScope.at ?? ""),
  );
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    const node = log.current;
    if (!node || !follow.current || !thread.messages.length) return;
    const messages = node.querySelector(".wb-messages:not([hidden])");
    const last = messages?.lastElementChild;
    if (!last) return;
    // Start reading at the question, or the answer on a short screen.
    const first = last.previousElementSibling;
    const target = error
      ? node.querySelector('[role="alert"]')
      : last.matches(".wb-response") &&
          first?.matches(".wb-user-message") &&
          first.offsetHeight + 140 < node.clientHeight
        ? first
        : last;
    if (target)
      node.scrollTop +=
        target.getBoundingClientRect().top - node.getBoundingClientRect().top;
  }, [thread.messages.at(-1)?.id, selected, error]);
  useEffect(() => {
    if (!prompt) return;
    setQuestion(prompt.text);
    setIntent(prompt.intent || "auto");
    if (prompt.scope?.worldId === scope.worldId) {
      const pin = prompt.scope;
      const samePin =
        thread.scope?.revision === pin.revision &&
        thread.scope?.timeline === pin.timeline &&
        String(thread.scope?.at ?? "") === String(pin.at ?? "");
      if (thread.saved && !samePin) {
        const id = crypto.randomUUID();
        setThreads((rows) => [
          ...rows,
          { id, title: "Source follow-up", messages: [], scope: pin },
        ]);
        selectThread(id);
        setQuestion(prompt.text);
        setIntent(prompt.intent || "auto");
        onConversation?.();
      } else {
        setThreads((rows) =>
          rows.map((t) => (t.id === selected ? { ...t, scope: pin } : t)),
        );
      }
    }
    setRefinement(null);
    setClarify(false);
    composer.current?.focus();
  }, [prompt]);
  function addMessages(id, messages) {
    setThreads((rows) =>
      rows.map((t) =>
        t.id === id
          ? {
              ...t,
              title: t.messages.length
                ? t.title
                : messages[0].text.slice(0, 48),
              messages: [...t.messages, ...messages],
            }
          : t,
      ),
    );
  }
  function candidate(
    value,
    input,
    threadId = selected,
    messageId,
    refining,
    question,
    submittedIntent,
  ) {
    const candidateScope = {
      worldId: scope.worldId,
      timeline: input.timeline,
      revision: value.baseRevision,
      at: input.at,
    };
    addMessages(threadId, [
      {
        id: messageId ? `${messageId}-result` : crypto.randomUUID(),
        role: "assistant",
        intent:
          submittedIntent ||
          input.intent ||
          Object.keys(workflows).find((k) => workflows[k] === input.workflow) ||
          "ask",
        scope: candidateScope,
        text: value.answer,
        question: question ?? input.text ?? input.question,
        refinement: refining,
        result: {
          ...value,
          workflow: input.workflow,
          direction: input.question,
          timeline: input.timeline,
          sessionId: input.sessionId,
        },
      },
    ]);
  }
  async function send(e) {
    e.preventDefault();
    if (!resolved) {
      setClarify(true);
      return;
    }
    if (resolved === "play" && !session) {
      onStories(question);
      return;
    }
    setError("");
    const saving = shared && resolved !== "play" && !thread.private;
    const text = question.trim();
    const previous = retry.current;
    const referenceIDs = scopedReferences.map((r) => r.id);
    const exact =
      saving &&
      previous?.pending &&
      previous.threadId === selected &&
      previous.text === text &&
      previous.intent === resolved &&
      previous.scope.revision === appliedScope.revision &&
      previous.scope.timeline === appliedScope.timeline &&
      String(previous.scope.at ?? "") === String(appliedScope.at ?? "") &&
      JSON.stringify(previous.referenceIDs) === JSON.stringify(referenceIDs);
    let input;
    try {
      input = exact
        ? previous.pending
        : {
            workflow,
            ...(saving && canon.world.capabilities?.conversationText
              ? { text, intent: resolved }
              : {}),
            question: conversationQuestion(
              text,
              resolved === "play"
                ? []
                : thread.messages.filter((m) => !m.pending),
              scopedReferences,
              refinement?.threadId === selected &&
                ["create", "change"].includes(resolved)
                ? refinement
                : undefined,
            ),
            ...(referenceIDs.length &&
            canon.world.capabilities?.reasonReferences
              ? { references: referenceIDs }
              : {}),
            revision: appliedScope.revision,
            timeline: appliedScope.timeline,
            ...(appliedScope.at ? { at: appliedScope.at } : {}),
            ...(resolved === "play"
              ? { sessionId: session.id, expectedVersion: session.version }
              : {}),
          };
    } catch (e) {
      setError(e.message);
      return;
    }
    retry.current = null;
    follow.current = true;
    let threadId = selected;
    if (resolved === "play" && !thread.private) {
      threadId = crypto.randomUUID();
      setThreads((rows) => [
        ...rows,
        {
          id: threadId,
          title: "Private story conversation",
          messages: [],
          private: true,
        },
      ]);
      setSelected(threadId);
      onConversation?.();
    }

    const messageId = exact ? previous.id : crypto.randomUUID();
    loads.current.delete(threadId);
    failed.current = null;
    const refining = refinement?.threadId === selected ? refinement : null;
    const submission = {
      id: messageId,
      role: "user",
      intent: resolved,
      text,
      scope: appliedScope,
      threadId,
      referenceIDs,
      pending: saving ? input : null,
    };
    if (!exact) addMessages(threadId, [submission]);
    setQuestion("");
    setBusy(true);
    setClarify(false);
    const request = new AbortController();
    controller.current = request;
    try {
      let result;
      if (saving) {
        if (!thread.saved) {
          await api(`${path}/conversations`, {
            id: threadId,
            title: question.trim().slice(0, 48),
            revision: input.revision,
            timeline: input.timeline,
            ...(input.at ? { at: input.at } : {}),
          });
          setThreads((rows) =>
            rows.map((t) =>
              t.id === threadId
                ? { ...t, saved: true, scope: appliedScope }
                : t,
            ),
          );
        }
        await api(`${path}/conversations/${threadId}/messages`, {
          id: messageId,
          request: input,
        });
        setThreads((rows) =>
          rows.map((t) =>
            t.id !== threadId
              ? t
              : {
                  ...t,
                  messages: t.messages.map((m) =>
                    m.id === messageId ? { ...m, pending: null } : m,
                  ),
                },
          ),
        );
        onConversation?.(threadId);
        result = await streamResult(
          `${path}/conversations/${threadId}/messages/${messageId}/generate`,
          request.signal,
        );
      } else
        result = await api(`${path}/reason`, input, { signal: request.signal });
      if (!request.signal.aborted) {
        candidate(result, input, threadId, messageId, refining, text, resolved);
        setRefinement(null);
        if (refining) setIntent("auto");
      }
    } catch (e) {
      failed.current = submission;
      if (!request.signal.aborted)
        setError(
          `${e.message} Your message is retained; retry only when ready to use another AI attempt.`,
        );
    } finally {
      setBusy(false);
      controller.current = null;
    }
  }
  const starter = (text, mode) => {
    setQuestion(text);
    setIntent(mode);
    composer.current?.focus();
  };
  const conversationTools = (
    <div className="wb-thread-tools">
      <button
        disabled={busy}
        onClick={() => {
          const next = {
            id: crypto.randomUUID(),
            title: "New conversation",
            messages: [],
          };
          setThreads((old) => [...old, next]);
          selectThread(next.id);
          setRefinement(null);
          setError("");
          onConversation?.();
        }}
      >
        New conversation
      </button>
      <label>
        Recent conversations
        <select
          value={selected}
          disabled={busy}
          onChange={(e) => {
            selectThread(e.target.value);
            setError("");
            const c = threads.find((t) => t.id === e.target.value);
            if (c?.saved) void loadThread(c).catch((e) => setError(e.message));
            onConversation?.(c?.saved ? c.id : undefined);
          }}
        >
          {threads.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
  return (
    <section className="wb-conversation" aria-label="AI workspace">
      {historyHost && createPortal(conversationTools, historyHost)}
      {pinHost &&
        createPortal(
          <span>
            {appliedScope.timeline} · revision {appliedScope.revision} ·{" "}
            {appliedScope.at == null || appliedScope.at === ""
              ? "All times"
              : `Time ${appliedScope.at}`}
          </span>,
          pinHost,
        )}
      <div
        ref={log}
        onScroll={() => {
          const node = log.current;
          follow.current =
            node.scrollHeight - node.scrollTop - node.clientHeight < 80;
        }}
        className="wb-thread"
        role="log"
        aria-label="Conversation"
        aria-live="polite"
        aria-relevant="additions"
      >
        {!historyHost && conversationTools}
        {session && (
          <details>
            <summary>
              Active story · {session.title} · turn {session.version}
            </summary>
            <p>
              Private session state · pinned revision {session.pinnedRevision} ·{" "}
              {session.timeline}. Outcomes require human review.
            </p>
            {session.memory?.summary && <p>{session.memory.summary}</p>}
            {session.definition?.participants?.map((id) => (
              <button
                key={id}
                onClick={() =>
                  onInspect({
                    worldId: scope.worldId,
                    id,
                    revision: session.pinnedRevision,
                    timeline: session.timeline,
                    at: "",
                  })
                }
              >
                Inspect character · {id}
              </button>
            ))}
            {Object.values(session.state || {}).map((record) => (
              <article key={record.id}>
                <span className="wb-status">Session state</span>
                <RecordSummary record={record} />
              </article>
            ))}
            {canEdit && !!Object.keys(session.state || {}).length && (
              <button onClick={onReviewStory}>Review story outcomes</button>
            )}
          </details>
        )}
        {!thread.messages.length && (
          <div className="wb-welcome">
            <p className="workspace-eyebrow">Your world, in conversation</p>
            <h2>What happens next?</h2>
            <p>Ask, imagine and shape this world.</p>
            <div className="wb-starters">
              <button
                onClick={() =>
                  starter("What do we know about this world?", "ask")
                }
              >
                Ask about canon
              </button>
              <button
                disabled={!canEdit}
                onClick={() => starter("Create a character who ", "create")}
              >
                Create a character
              </button>
              <button
                disabled={!canEdit}
                onClick={() => starter("Suggest a change to ", "change")}
              >
                Suggest a change
              </button>
              <button onClick={() => onStories("")}>Start an adventure</button>
            </div>
          </div>
        )}
        {threads.map((conversation) => (
          <div
            key={conversation.id}
            className="wb-messages"
            hidden={conversation.id !== selected}
          >
            {conversation.messages.map((message) =>
              message.role === "user" ? (
                <article key={message.id} className="wb-user-message">
                  <span>
                    {message.actor || "You"} · {message.intent} · revision{" "}
                    {message.scope.revision} · {message.scope.timeline}
                  </span>
                  <p className="wb-prose">{message.text}</p>
                  {message.pending && !busy && (
                    <button
                      onClick={() => {
                        retry.current = message;
                        starter(message.text, message.intent);
                      }}
                    >
                      Edit unsent message
                    </button>
                  )}
                  {message.status && (
                    <small>
                      {message.status === "complete"
                        ? "Reply saved"
                        : `Reply ${message.status}`}
                    </small>
                  )}
                  {message.actor === email && message.status === "saved" && (
                    <button
                      disabled={busy}
                      onClick={async () => {
                        loads.current.delete(thread.id);
                        setBusy(true);
                        setError("");
                        const request = new AbortController();
                        controller.current = request;
                        try {
                          await streamResult(
                            `${path}/conversations/${thread.id}/messages/${message.id}/generate`,
                            request.signal,
                          );
                          await loadThread(thread);
                        } catch (e) {
                          setError(e.message);
                        } finally {
                          setBusy(false);
                          controller.current = null;
                        }
                      }}
                    >
                      Generate reply to saved message
                    </button>
                  )}
                </article>
              ) : (
                <WorldResponse
                  key={message.id}
                  message={message}
                  api={api}
                  path={path}
                  canEdit={canEdit}
                  changePreview={canon.world.capabilities?.changePreview}
                  privateDrafts={canon.world.capabilities?.privateDrafts}
                  conversationId={
                    conversation.saved && !conversation.private
                      ? conversation.id
                      : undefined
                  }
                  library={library}
                  archived={canon.world.archived}
                  session={session}
                  onInspect={onInspect}
                  onExplore={(source) =>
                    onExplore(
                      source,
                      conversation.saved ? conversation.id : undefined,
                    )
                  }
                  onEdit={onEdit}
                  onPropose={onPropose}
                  onReviewProposal={
                    onReviewProposal &&
                    ((id) =>
                      onReviewProposal(
                        id,
                        conversation.saved ? conversation.id : undefined,
                      ))
                  }
                  onRefine={(value) => {
                    setRefinement({ ...value, threadId: conversation.id });
                    setThreads((rows) =>
                      rows.map((t) =>
                        t.id === conversation.id
                          ? { ...t, scope: message.scope }
                          : t,
                      ),
                    );
                    setIntent("create");
                    setQuestion("");
                    composer.current?.focus();
                  }}
                  onSaveTurn={onSaveTurn}
                  onPremise={onPremise}
                  onChoice={(text) => starter(text, "play")}
                />
              ),
            )}
          </div>
        ))}
        {error && (
          <div role="alert">
            <p>{error}</p>
            {failed.current?.threadId === selected && (
              <button
                onClick={() => {
                  const row = thread.messages.find(
                    (m) => m.id === failed.current.id,
                  );
                  retry.current = row?.pending ? row : null;
                  starter(failed.current.text, failed.current.intent);
                }}
              >
                Edit and retry message
              </button>
            )}
          </div>
        )}
        {busy && (
          <p role="status">
            {progress || "Consulting this world…"}{" "}
            <button
              onClick={() => {
                controller.current?.abort();
                setError(
                  "Generation stopped in this browser. Provider work may already have used an allowance.",
                );
              }}
            >
              Stop waiting
            </button>
          </p>
        )}
        <div className="wb-context-actions">
          <button onClick={() => setVisuals((v) => !v)} aria-expanded={visuals}>
            Relationships &amp; timeline
          </button>
          <button onClick={() => onExplore()}>Explore canon</button>
        </div>
        {visuals && (
          <PinnedViews
            key={JSON.stringify([
              path,
              appliedScope.revision,
              appliedScope.timeline,
              appliedScope.at,
            ])}
            api={api}
            path={path}
            pin={appliedScope}
            onInspect={onInspect}
            onExplore={(source) =>
              onExplore(source, thread.saved ? thread.id : undefined)
            }
          />
        )}
        <details>
          <summary>Long-running generation</summary>
          <WorldGenerations
            api={api}
            path={path}
            archived={canon.world.archived}
            request={{
              workflow,
              question,
              revision: appliedScope.revision,
              timeline: appliedScope.timeline,
              ...(appliedScope.at ? { at: appliedScope.at } : {}),
              ...(resolved === "play"
                ? { sessionId: session?.id, expectedVersion: session?.version }
                : {}),
            }}
            onCandidate={candidate}
          />
        </details>
        <details className="wb-conversation-notice">
          <summary>Conversation context and history</summary>
          <p className="wb-muted">
            {shared
              ? "World conversations are shared with all current members and saved with attribution. Play stays private."
              : "Conversations last while this world stays open. Stories and saved proposals persist."}{" "}
            AI answers use the last three requests and attached references as
            context; earlier answers are not canon.
          </p>
        </details>
        {shared && thread.saved && (
          <div className="wb-saved-conversation">
            Shared world conversation ·{" "}
            <a
              href={worldHref(scope.worldId, "workspace", {
                conversation: thread.id,
                revision: thread.scope.revision,
                timeline: thread.scope.timeline,
                at: thread.scope.at,
              })}
            >
              Link to conversation
            </a>{" "}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void loadThread(thread).catch((e) => setError(e.message))
              }
            >
              Refresh saved results
            </button>
          </div>
        )}
        {clarify && (
          <div role="status">
            <p>Do you want to ask about published canon or prepare a change?</p>
            <button type="button" onClick={() => setIntent("ask")}>
              Ask about this
            </button>
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => setIntent("change")}
            >
              Prepare a draft change
            </button>
          </div>
        )}
      </div>
      <form className="wb-composer" onSubmit={send}>
        {refinement?.threadId === selected &&
          ["create", "change"].includes(resolved) && (
            <p role="status">
              Refining{" "}
              {refinement.operations.find((op) => op.record?.label)?.record
                .label || "this draft"}{" "}
              · a new candidate will appear for comparison.
              <button type="button" onClick={() => setRefinement(null)}>
                Leave refinement
              </button>
            </p>
          )}
        {localSaved && (
          <small>
            Saved on this device · AI prompts are never sent automatically
          </small>
        )}
        {localError && <p role="alert">{localError}</p>}
        <div className="wb-chips">
          {scopedReferences.map((r) => (
            <button
              type="button"
              key={`${r.id}:${r.revision}:${r.timeline}`}
              onClick={() => onRemoveReference(r)}
            >
              Remove context · {r.label || r.id} · r{r.revision} · {r.timeline}
            </button>
          ))}
        </div>
        {thread.scope && !thread.saved && resolved !== "play" && (
          <button
            type="button"
            onClick={() =>
              setThreads((rows) =>
                rows.map((t) =>
                  t.id === selected ? { ...t, scope: undefined } : t,
                ),
              )
            }
          >
            Use displayed world context
          </button>
        )}
        <p className="wb-audience">
          {resolved === "play" && session ? (
            `Private · turn ${session.version}`
          ) : thread.private ? (
            "Private"
          ) : shared ? (
            <>
              Shared<span className="wb-sr-only"> world conversation</span>
            </>
          ) : (
            "Local"
          )}
          <span className="wb-sr-only">
            {" "}
            · revision {appliedScope.revision} · {appliedScope.timeline}
          </span>
        </p>
        <label className="wb-composer-input">
          <span className="wb-sr-only">Question or creative direction</span>
          <textarea
            ref={composer}
            placeholder={
              thread.messages.length
                ? "Ask a follow-up…"
                : "Ask, create or explore your world…"
            }
            value={question}
            maxLength={4000}
            onChange={(e) => {
              setQuestion(e.target.value);
              setClarify(false);
            }}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === "Enter")
                e.currentTarget.form.requestSubmit();
            }}
            disabled={busy || canon.world.archived}
          />
        </label>
        <label className="wb-intent">
          <span className="wb-sr-only">Intent</span>
          <select
            value={intent}
            onChange={(e) => {
              setIntent(e.target.value);
              setClarify(false);
            }}
            disabled={busy}
          >
            <option value="auto">Auto{resolved ? ` · ${resolved}` : ""}</option>
            <option value="ask">Ask</option>
            <option value="create" disabled={!canEdit}>
              Create
            </option>
            <option value="change" disabled={!canEdit}>
              Change
            </option>
            <option value="play">Play</option>
            <option value="narrative">Draft narrative</option>
            <option value="check">Check consistency</option>
          </select>
        </label>
        <button
          className="wb-primary"
          aria-label="Send message"
          title="Send message (Ctrl or ⌘ + Enter)"
          disabled={
            busy ||
            canon.world.archived ||
            !question.trim() ||
            (["create", "change"].includes(resolved) && !canEdit)
          }
        >
          Send <span aria-hidden="true">↑</span>
        </button>
        <small className="wb-sr-only">
          Ctrl/⌘ + Enter to send. Generated changes always need human review.
        </small>
      </form>
    </section>
  );
}
