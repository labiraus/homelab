import WorldChangePreview from "./WorldChangePreview.jsx";
import WorldSyncStatus from "./WorldSyncStatus.jsx";
import useLocalWriting from "./useLocalWriting.js";
import WorldSceneState from "./WorldSceneState.jsx";
import WorldDiscovery from "./WorldDiscovery.jsx";
import WorldEstablished from "./WorldEstablished.jsx";
import WorldConfiguration from "./WorldConfiguration.jsx";
import WorldStoryScene from "./WorldStoryScene.jsx";
import useWorldDialog from "./useWorldDialog.js";
import { createPortal } from "react-dom";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { parseWorldJSON } from "./worldTicks.js";
import { createCalendarFormatter } from "./worldCalendar.js";
import { HistoryPanel, ReconciliationPanel } from "./WorldHistory.jsx";
import WorldRecordEditor from "./WorldRecordEditor.jsx";
import WorldDocumentSource from "./WorldDocumentSource.jsx";
import WorldAdministration from "./WorldAdministration.jsx";
import WorldStorySetup from "./WorldStorySetup.jsx";
import WorldWorkspace from "./WorldWorkspace.jsx";
import WorldInspector from "./WorldInspector.jsx";
import { RecordSummary } from "./WorldResponse.jsx";
import {
  readWorldRoute,
  worldHref,
  sections,
  humanLabel,
} from "./worldWorkspace.js";
import WorldConnections from "./WorldConnections.jsx";
import WorldViews from "./WorldViews.jsx";
import WorldUsers from "./WorldUsers.jsx";
import WorldTimelineBranch from "./WorldTimelineBranch.jsx";
import ProposalFindings from "./WorldFindings.jsx";

import { worldRequest, setDeviceActor } from "./worldOffline.js";
const base = import.meta.env.VITE_API_BASE_URL ?? "";
export function api(path, body, options = {}) {
  return worldRequest(path, body, options, onlineApi);
}
export async function onlineApi(path, body, options = {}) {
  const response = await fetch(`${base}/api/worlds${path}`, {
    redirect: "manual",
    signal: options.signal,
    method: body === undefined ? "GET" : "POST",
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch((error) => {
    error.networkFailure = true;
    throw error;
  });
  if (response.type === "opaqueredirect")
    throw Object.assign(new Error("Sign in again to continue."), {
      status: 401,
    });
  const text = await response.text();
  // Successful responses must never hide a precision/parse failure as empty canon.
  let data;
  try {
    data = parseWorldJSON(text);
  } catch (error) {
    if (response.ok) throw error;
    data = {};
  }
  if (!response.ok) {
    const error = new Error(
      data.error ||
        (response.status === 404
          ? "Worldbuilder is not enabled, or you do not have access to this world."
          : "Worldbuilder request failed"),
    );
    error.status = response.status;
    throw error;
  }
  return data;
}
const id = () => crypto.randomUUID();
const mergeRows = (before, after, key = "id") => [
  ...new Map([...before, ...after].map((row) => [row[key], row])).values(),
];
export default function Worldbuilder({ email }) {
  setDeviceActor(email);
  const [headerHost, setHeaderHost] = useState(null);
  const worldMenu = useRef(null);
  const menuTrigger = useRef(null);
  const worldNameInput = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const [worldQuery, setWorldQuery] = useState("");
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  useEffect(() => {
    if (!menuOpen) return;
    const dismissOutside = (event) => {
      if (!worldMenu.current?.contains(event.target)) closeMenu();
    };
    const escape = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeMenu();
      menuTrigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("focusin", dismissOutside);
    worldMenu.current?.addEventListener("keydown", escape);
    const root = worldMenu.current;
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("focusin", dismissOutside);
      root?.removeEventListener("keydown", escape);
    };
  }, [menuOpen, closeMenu]);
  useEffect(() => {
    if (menuOpen && createOpen) worldNameInput.current?.focus();
  }, [menuOpen, createOpen]);
  useLayoutEffect(() => {
    setHeaderHost(document.getElementById("world-header-tools"));
  }, []);
  const [worlds, setWorlds] = useState([]),
    [selected, setSelected] = useState(() => readWorldRoute().worldId || ""),
    [name, setName] = useState(""),
    [error, setError] = useState("");
  const [moreWorlds, setMoreWorlds] = useState(false);
  const [worldOffset, setWorldOffset] = useState(0);
  const [worldsBusy, setWorldsBusy] = useState(false);
  const [available, setAvailable] = useState(false);
  const [listRetry, setListRetry] = useState(0);
  const selectedWorld = worlds.find((w) => w.id === selected);
  const [worldLookupRetry, setWorldLookupRetry] = useState(0);
  useEffect(() => {
    if (!available || !selected || selectedWorld) return;
    let active = true;
    setError("");
    api(`/${encodeURIComponent(selected)}`)
      .then((world) => {
        if (active) setWorlds((rows) => mergeRows(rows, [world]));
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [available, selected, !!selectedWorld, worldLookupRetry]);
  useEffect(() => {
    let active = true;
    api("")
      .then((rows) => {
        if (active) {
          setAvailable(true);
          setError("");
          setWorlds(rows);
          setWorldOffset(rows.length);
          setMoreWorlds(rows.length === 100);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [listRetry]);
  useEffect(() => {
    const sync = () => {
      setSelected(readWorldRoute().worldId || "");
      setMenuOpen(false);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  function selectWorld(value) {
    closeMenu();
    setSelected(value);
    window.location.hash = value ? worldHref(value) : "#/worlds";
  }
  async function create(e) {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    setCreateError("");
    try {
      const w = await api("", { id: id(), name });
      const first = await api("");
      setWorlds(mergeRows(first, [w]));
      setWorldOffset(first.length);
      setMoreWorlds(first.length === 100);
      selectWorld(w.id);
      setName("");
      setError("");
    } catch (e) {
      setCreateError(e.message);
    } finally {
      setCreating(false);
    }
  }
  function openCreation() {
    setCreateOpen(true);
    setMenuOpen(true);
  }
  const worldError = error && (
    <p role="alert">
      {error}
      {!available && (
        <button onClick={() => setListRetry((v) => v + 1)}>Retry worlds</button>
      )}
      {available && selected && !selectedWorld && (
        <button onClick={() => setWorldLookupRetry((v) => v + 1)}>
          Retry selected world
        </button>
      )}
    </p>
  );
  const loadMoreWorlds = moreWorlds && (
    <button
      disabled={worldsBusy}
      onClick={async () => {
        setWorldsBusy(true);
        try {
          const rows = await api(`?offset=${worldOffset}&limit=100`);
          setWorlds((current) => mergeRows(current, rows));
          setWorldOffset(worldOffset + rows.length);
          setMoreWorlds(rows.length === 100);
        } catch (e) {
          setError(e.message);
        } finally {
          setWorldsBusy(false);
        }
      }}
    >
      {worldsBusy ? "Loading worlds…" : "Load more worlds"}
    </button>
  );
  const worldTools = (
    <div className="wb-world-tools worldbuilder">
      <label>
        <span className="wb-sr-only">Open world</span>
        <select
          title={selectedWorld?.name || "Choose a world"}
          value={selected}
          onChange={(e) => selectWorld(e.target.value)}
        >
          <option value="">Choose a world</option>
          {worlds.map((w) => (
            <option key={w.id} value={w.id}>
              {w.name}
              {w.archived ? " (archived)" : ""}
            </option>
          ))}
        </select>
      </label>
      <div ref={worldMenu} className="wb-world-menu">
        <button
          ref={menuTrigger}
          type="button"
          className="wb-world-menu-trigger"
          title="World menu"
          aria-label="World menu"
          aria-expanded={menuOpen}
          aria-controls="world-menu-panel"
          onClick={() => {
            setCreateOpen(false);
            setMenuOpen((open) => !open);
          }}
        >
          <span className="wb-menu-label">World menu</span>
          <span aria-hidden="true">•••</span>
        </button>
        {menuOpen && (
          <div
            id="world-menu-panel"
            className="wb-world-menu-panel"
            role="region"
            aria-label="World actions"
          >
            <p className="wb-menu-heading">Your worlds</p>
            <a
              className="wb-menu-action"
              href="#/worlds"
              onClick={() => selectWorld("")}
            >
              Browse all worlds <span aria-hidden="true">→</span>
            </a>
            {loadMoreWorlds}
            <button
              type="button"
              className="wb-menu-action"
              aria-expanded={createOpen}
              aria-controls="world-create-form"
              disabled={!available}
              onClick={() => setCreateOpen((open) => !open)}
            >
              Create a world <span aria-hidden="true">+</span>
            </button>
            {createOpen && (
              <form id="world-create-form" onSubmit={create}>
                <label>
                  World name
                  <input
                    ref={worldNameInput}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    maxLength={200}
                    disabled={creating}
                  />
                </label>
                {createError && <p role="alert">{createError}</p>}
                <button
                  className="wb-primary"
                  disabled={!available || creating}
                >
                  {creating ? "Creating world…" : "Create world"}
                </button>
              </form>
            )}
            {available && (
              <details className="wb-menu-administration">
                <summary>Account administration</summary>
                <WorldUsers api={api} />
              </details>
            )}
          </div>
        )}
      </div>
    </div>
  );
  const matchingWorlds = worlds.filter((world) =>
    world.name
      .toLocaleLowerCase()
      .includes(worldQuery.trim().toLocaleLowerCase()),
  );
  return (
    <section className="workspace-shell worldbuilder">
      {headerHost ? createPortal(worldTools, headerHost) : worldTools}
      {worldError}
      {!selected && (
        <section
          className="wb-world-library"
          aria-labelledby="world-library-title"
        >
          <header className="wb-library-heading">
            <div>
              <p className="workspace-eyebrow">Worldbuilder</p>
              <h1 id="world-library-title">Your worlds</h1>
              <WorldDiscovery api={api} />
              <p>
                Pick up a story, explore your canon, or imagine something new.
              </p>
            </div>
            <button
              className="wb-primary"
              disabled={!available}
              onClick={openCreation}
            >
              Create a world
            </button>
          </header>
          {!available && !error && <p role="status">Loading your worlds…</p>}
          {available && (
            <>
              {worlds.length > 0 && (
                <div className="wb-library-filter">
                  <label>
                    Find a world
                    <input
                      type="search"
                      value={worldQuery}
                      onChange={(e) => setWorldQuery(e.target.value)}
                      placeholder="Search world names"
                    />
                  </label>
                  <p role="status">
                    {matchingWorlds.length}{" "}
                    {matchingWorlds.length === 1 ? "world" : "worlds"}
                    {moreWorlds ? " loaded · Load more to see the rest" : ""}
                  </p>
                </div>
              )}
              <div className="wb-world-grid">
                {matchingWorlds.map((world) => (
                  <a
                    key={world.id}
                    className="wb-world-card"
                    href={worldHref(world.id)}
                  >
                    <div className="wb-world-card-meta">
                      <span>{humanLabel(world.role || "member")}</span>
                      <span
                        className={`wb-world-status${world.archived ? " is-archived" : ""}`}
                      >
                        {world.archived ? "Archived" : "Active"}
                      </span>
                    </div>
                    <h2 title={world.name}>{world.name}</h2>
                    <p>
                      {world.archived
                        ? "Browse this world's canon and history."
                        : "Explore, create and continue your stories."}
                    </p>
                    <span className="wb-world-card-open">
                      {world.archived ? "Browse world" : "Open workspace"}{" "}
                      <span aria-hidden="true">→</span>
                    </span>
                  </a>
                ))}
              </div>
              {!worlds.length && (
                <div className="wb-library-empty">
                  <h2>Your next story starts here</h2>
                  <p>
                    Create your first world to start shaping its people, places
                    and stories.
                  </p>
                </div>
              )}
              {worlds.length > 0 && !matchingWorlds.length && (
                <p>
                  No loaded worlds match “{worldQuery}”. Try another name
                  {moreWorlds ? " or load more worlds" : ""}.
                </p>
              )}
              {loadMoreWorlds}
            </>
          )}
        </section>
      )}
      {selected && available && !selectedWorld && !error && (
        <p role="status">Loading selected world…</p>
      )}
      {selected && selectedWorld && (
        <World
          key={`${email}:${selected}`}
          worldId={selected}
          email={email}
          initialTimeline={selectedWorld.defaultTimeline || "main"}
          onWorld={(w) => setWorlds((rows) => mergeRows(rows, [w]))}
        />
      )}
    </section>
  );
}
function World({ worldId, email, initialTimeline = "main", onWorld }) {
  const path = `/${encodeURIComponent(worldId)}`;
  const [section, setSection] = useState(
    () => readWorldRoute().section || "workspace",
  );
  const [navOpen, setNavOpen] = useState(false);
  const navigation = useRef(null);
  const closeNavigation = useCallback(() => setNavOpen(false), []);
  useWorldDialog(navigation, navOpen, closeNavigation);
  const [compact, setCompact] = useState(
    () => window.matchMedia?.("(max-width: 1100px)").matches ?? false,
  );
  useEffect(() => {
    const media = window.matchMedia?.("(max-width: 1100px)");
    if (!media) return;
    const update = () => {
      setCompact(media.matches);
      setNavOpen(false);
    };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [historyHost, setHistoryHost] = useState(null);
  const [pinHost, setPinHost] = useState(null);
  const [linkedConversation, setLinkedConversation] = useState(null);
  const [inspector, setInspector] = useState(null);
  const [references, setReferences] = useState([]);
  const [prompt, setPrompt] = useState(null);
  const [proposalFilter, setProposalFilter] = useState("all");
  const searchInput = useRef(null);
  const reviewQueue = useRef(null);
  const heading = useRef(null);
  const inspectorReturn = useRef(null);
  const workspaceReturn = useRef(null);
  const layout = useRef(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const proposalRetry = useRef(null),
    turnRetry = useRef(null);
  function navigate(next, params = {}) {
    if (!mounted.current) return;
    setSection(next);
    setNavOpen(false);
    setInspector(null);
    setConnectionScope(null);
    setLinkedRecord(null);
    window.scrollTo?.(0, 0);
    window.location.hash = worldHref(worldId, next, params);
  }
  useEffect(() => {
    const sync = () => {
      const route = readWorldRoute();
      if (route.worldId !== worldId) return;
      setSection(route.section);
      setNavOpen(false);
      setInspector(null);
      setConnectionScope(null);
      setLinkedRecord(null);
      const p = route.params;
      setLinkedConversation(p.get("conversation"));
      if (
        p.get("record") &&
        /^\d+$/.test(p.get("revision") || "") &&
        p.get("timeline")
      )
        setInspector({
          worldId,
          id: p.get("record"),
          revision: Number(p.get("revision")),
          timeline: p.get("timeline"),
          at: p.get("at") || "",
        });
      if (p.get("proposal"))
        setReconcileTarget({ kind: "changes", id: p.get("proposal") });
      if (p.get("session"))
        void run(async () =>
          resume(
            await api(
              `${path}/sessions/${encodeURIComponent(p.get("session"))}`,
            ),
          ),
        );
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [worldId]);
  useEffect(() => {
    if (section === "workspace" && workspaceReturn.current) {
      const { trigger } = workspaceReturn.current;
      workspaceReturn.current = null;
      if (trigger?.isConnected && !trigger.closest("[hidden]")) {
        trigger.focus();
        return;
      }
    }
    if (section !== workspaceReturn.current?.destination)
      workspaceReturn.current = null;
    if (section === "workspace" && prompt)
      layout.current?.querySelector(".wb-composer textarea")?.focus();
    else heading.current?.focus({ preventScroll: true });
  }, [section]);
  const [canon, setCanon] = useState(null),
    [changes, setChanges] = useState([]),
    [sessions, setSessions] = useState([]),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [timeline, setTimeline] = useState(initialTimeline),
    [revision, setRevision] = useState(""),
    [at, setAt] = useState(""),
    [query, setQuery] = useState(""),
    [recordKind, setRecordKind] = useState(""),
    [searchMode, setSearchMode] = useState("lexical");
  const [operations, setOperations] = useState([]),
    [reason, setReason] = useState("");
  const [stagedRevision, setStagedRevision] = useState(null);
  const [stagedScope, setStagedScope] = useState(null);
  const [stagedBefore, setStagedBefore] = useState({});
  const [reconcileTarget, setReconcileTarget] = useState(null);
  const [editing, setEditing] = useState(null);
  const [editorKey, setEditorKey] = useState(0);
  const [catalog, setCatalog] = useState([]);
  const [editingRevision, setEditingRevision] = useState(null);
  const [linkedRecord, setLinkedRecord] = useState(null);
  const [connectionScope, setConnectionScope] = useState(null);
  const [canonFilters, setCanonFilters] = useState(() =>
    new URLSearchParams({ timeline: initialTimeline, limit: "500" }).toString(),
  );
  const [listOffsets, setListOffsets] = useState({
    changes: 0,
    sessions: 0,
    turns: 0,
  });
  const [moreLists, setMoreLists] = useState({});
  const [establishedSeed, setEstablishedSeed] = useState(null);
  const [reviewReason, setReviewReason] = useState("");
  const [setupOpen, setSetupOpen] = useState(false);
  const [sceneOpen, setSceneOpen] = useState(false);
  const [session, setSession] = useState(null),
    [turns, setTurns] = useState([]),
    [premiseCandidate, setPremiseCandidate] = useState(""),
    [narration, setNarration] = useState("");
  const [scene, setScene] = useState({});
  const [manualPin, setManualPin] = useState(null);
  useEffect(() => {
    if (!manualPin) setScene(session?.scene || {});
  }, [session?.id, session?.version, manualPin]);
  const latestManual = useRef(null);
  latestManual.current = { narration, scene, manualPin };
  const [turnReceipt, setTurnReceipt] = useState(null);
  const localWriting = useMemo(
    () => ({
      narration,
      operations,
      reason,
      stagedRevision,
      stagedScope,
      stagedBefore,
      scene,
      manualPin,
    }),
    [
      narration,
      operations,
      reason,
      stagedRevision,
      stagedScope,
      stagedBefore,
      scene,
      manualPin,
    ],
  );
  const { localSaved, localError } = useLocalWriting(
    `${path}/manual`,
    localWriting,
    (v) => {
      setNarration(v.narration || "");
      setOperations(v.operations || []);
      setReason(v.reason || "");
      setStagedRevision(v.stagedRevision ?? null);
      setStagedBefore(v.stagedBefore || {});
      setStagedScope(v.stagedScope || null);
      if (v.scene) setScene(v.scene);
      setManualPin(v.manualPin || null);
    },
  );

  useEffect(() => {
    const node = layout.current;
    if (!node) return;
    const viewport = window.visualViewport;
    let resizeFrame;
    const update = () => {
      const bottom = viewport
        ? viewport.height + viewport.offsetTop
        : window.innerHeight;
      node.style.setProperty(
        "--wb-available-height",
        `${Math.max(120, bottom - node.getBoundingClientRect().top - 12)}px`,
      );
    };
    const resize = () => {
      update();
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(() => {
        const composer = document.activeElement?.closest(".wb-composer");
        if (!composer || !node.contains(composer)) return;
        const bottom = viewport
          ? viewport.height + viewport.offsetTop
          : window.innerHeight;
        const overflow = composer.getBoundingClientRect().bottom - bottom;
        if (overflow > 0) {
          window.scrollBy({ top: overflow + 12, behavior: "instant" });
          update();
        }
      });
    };
    update();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    observer?.observe(document.querySelector(".topbar") || node);
    const scopeBar = node.previousElementSibling;
    if (scopeBar) observer?.observe(scopeBar);
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", update, { passive: true });
    viewport?.addEventListener("resize", resize);
    viewport?.addEventListener("scroll", update);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(resizeFrame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", update);
      viewport?.removeEventListener("resize", resize);
      viewport?.removeEventListener("scroll", update);
    };
  }, [!!canon, section]);

  function loadCanonPage(params, token) {
    if (params.get("kind")) return api(`${path}/canon?${params}`);
    if (params.get("mode") === "hybrid" && params.get("q")) {
      return api(`${path}/search`, {
        revision: Number(params.get("revision") || canon?.world.revision || 0),
        timeline: params.get("timeline"),
        query: params.get("q"),
        ...(params.has("at") ? { at: params.get("at") } : {}),
        limit: Number(params.get("limit") || 500),
        offset: Number(params.get("offset") || 0),
        ...(token ? { searchToken: token } : {}),
      });
    }
    return api(`${path}/${params.get("q") ? "search" : "canon"}?${params}`);
  }
  async function reload(interactive = false) {
    const params =
      interactive === true
        ? new URLSearchParams({ timeline, limit: "500" })
        : new URLSearchParams(canonFilters);
    if (interactive === true && revision !== "")
      params.set("revision", revision);
    if (interactive === true && at !== "") params.set("at", at);
    if (interactive === true && recordKind) params.set("kind", recordKind);
    if (interactive === true && query) {
      params.set("q", query);
      // Save callbacks refresh without spending another inference attempt.
      params.set("mode", interactive === true ? searchMode : "lexical");
    }
    if (interactive !== true) params.delete("mode");
    const [c, d, s] = await Promise.all([
      loadCanonPage(params),
      api(`${path}/changes`),
      api(`${path}/sessions`),
    ]);
    if (!mounted.current) return;
    setCanon(c);
    onWorld?.(c.world);
    setCanonFilters(params.toString());
    setChanges(d);
    setSessions(s);
    setListOffsets((old) => ({
      ...old,
      changes: d.length,
      sessions: s.length,
    }));
    setMoreLists((old) => ({
      ...old,
      changes: d.length === 100,
      sessions: s.length === 100,
    }));
  }
  useEffect(() => {
    let active = true;
    Promise.all([
      api(
        `${path}/canon?${new URLSearchParams({ timeline: initialTimeline, limit: "500" })}`,
      ),
      api(`${path}/changes`),
      api(`${path}/sessions`),
    ])
      .then(([c, d, s]) => {
        if (active) {
          setCanon(c);
          setChanges(d);
          setSessions(s);
          setListOffsets((old) => ({
            ...old,
            changes: d.length,
            sessions: s.length,
          }));
          setMoreLists((old) => ({
            ...old,
            changes: d.length === 100,
            sessions: s.length === 100,
          }));
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [path]);
  useEffect(() => {
    if (!canon) return;
    let active = true;
    async function loadCatalog() {
      const result = [];
      let offset = 0;
      while (true) {
        const params = new URLSearchParams({
          timeline: canon.timeline || timeline,
          revision: String(canon.revision),
          kind: "type,entity,source,timeline,world_settings",
          limit: "500",
          offset: String(offset),
        });
        const page = await api(`${path}/canon?${params}`);
        result.push(...page.records);
        offset += page.records.length;
        if (offset >= page.total || page.records.length === 0) break;
      }
      if (active) setCatalog(result);
    }
    void loadCatalog().catch((e) => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
    };
  }, [path, canon?.revision, canon?.timeline]);
  async function run(fn) {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  function stage(operation) {
    if (operations.length && stagedRevision !== canon.revision) {
      setError(
        "Load the draft's original revision or clear staged changes before editing another revision.",
      );
      return;
    }
    if (!operations.length) {
      setStagedRevision(canon.revision);
      const filters = new URLSearchParams(canonFilters);
      setStagedScope({
        timeline: canon.timeline || filters.get("timeline"),
        at: filters.get("at") ?? "",
      });
      setStagedBefore(
        Object.fromEntries(
          [...catalog, ...canon.records].map((r) => [r.id, r]),
        ),
      );
    }
    setOperations((current) => [
      ...current.filter((op) => op.id !== operation.id),
      operation,
    ]);
  }
  async function propose(
    ops = operations,
    baseRevision = stagedRevision ?? canon.revision,
  ) {
    const body = { baseRevision, reason, operations: ops };
    const signature = JSON.stringify(body);
    if (proposalRetry.current?.signature !== signature)
      proposalRetry.current = { signature, id: id() };
    await api(`${path}/changes`, { ...body, id: proposalRetry.current.id });
    proposalRetry.current = null;
    setOperations([]);
    setStagedRevision(null);
    setStagedScope(null);
    await reload();
  }
  async function resume(s) {
    const rows = await api(`${path}/sessions/${s.id}/turns`);
    setSession(s);
    setSceneOpen(true);
    setSetupOpen(false);
    setTurns(rows);
    setListOffsets((old) => ({ ...old, turns: rows.length }));
    setMoreLists((old) => ({ ...old, turns: rows.length === 100 }));
  }
  async function saveTurn(
    text = narration,
    ops = operations,
    candidate = null,
    requestId,
  ) {
    if (
      candidate &&
      (candidate.sessionId !== session?.id ||
        candidate.sessionVersion !== session?.version)
    )
      throw new Error(
        "Resume the candidate’s original story version or generate a fresh turn.",
      );
    if (
      !candidate &&
      manualPin &&
      (manualPin.id !== session.id || manualPin.version !== session.version)
    )
      throw Error(
        "This manual writing belongs to another story version. Inspect the current scene, then explicitly reauthor it.",
      );
    const body = {
      expectedVersion: candidate?.sessionVersion ?? session.version,
      narration: text,
      operations: ops,
      ...(!candidate && canon.world.capabilities?.sandbox ? { scene } : {}),
      ...(candidate
        ? {
            memorySummary: candidate.memorySummary,
            choices: candidate.choices,
            direction: candidate.direction,
          }
        : {}),
    };
    const signature = JSON.stringify({ sessionId: session.id, ...body });
    if (turnRetry.current?.signature !== signature)
      turnRetry.current = { signature, id: requestId || id() };
    const submitted = latestManual.current;
    const receipt = await api(`${path}/sessions/${session.id}/turns`, {
      requestId: turnRetry.current.id,
      ...body,
    });
    turnRetry.current = null;
    if (!candidate) {
      // Clear only the exact writing submitted by the manual editor.
      const current = latestManual.current;
      if (
        current.narration === submitted.narration &&
        current.scene === submitted.scene &&
        current.manualPin === submitted.manualPin
      ) {
        setNarration("");
        setManualPin(null);
      }
      setOperations((current) => (current === ops ? [] : current));
      setTurnReceipt({ sessionId: session.id, local: !!receipt?.local });
    }
    try {
      await resume(await api(`${path}/sessions/${session.id}`));
      await reload();
    } catch (e) {
      // The write was acknowledged. A failed refresh must not invite a new write.
      setError(
        `Turn saved${receipt?.local ? " on this device" : ""}. Reopen the story to refresh it. ${e.message}`,
      );
    }
    return receipt;
  }
  async function loadMoreCanon() {
    const params = new URLSearchParams(canonFilters);
    params.set("revision", String(canon.revision));
    params.set("offset", String(canon.records.length));
    const next = await loadCanonPage(params, canon.searchToken);
    setCanon({ ...canon, records: mergeRows(canon.records, next.records) });
  }
  async function loadMoreList(kind) {
    const suffix = kind === "turns" ? `sessions/${session.id}/turns` : kind;
    const rows = await api(
      `${path}/${suffix}?limit=100&offset=${listOffsets[kind]}`,
    );
    if (kind === "changes") setChanges(mergeRows(changes, rows));
    if (kind === "sessions") setSessions(mergeRows(sessions, rows));
    if (kind === "turns") setTurns(mergeRows(turns, rows, "version"));
    setListOffsets({ ...listOffsets, [kind]: listOffsets[kind] + rows.length });
    setMoreLists({ ...moreLists, [kind]: rows.length === 100 });
  }
  function listMore(kind, caption) {
    return (
      moreLists[kind] && (
        <button onClick={() => void run(() => loadMoreList(kind))}>
          Load more {caption}
        </button>
      )
    );
  }
  function editRecord(record, recordRevision = canon.revision) {
    if (record.kind === "established_account") {
      navigate("drafts");
      return;
    }
    navigate("drafts");
    setEditing(record);
    setEditingRevision(recordRevision);
    setEditorKey((key) => key + 1);
  }
  const canEdit =
    canon &&
    !canon.world.archived &&
    (["author", "reader", "owner", "admin", "editor"].includes(
      canon.world.role,
    ) ||
      canon.world.superuser);
  const canReview =
    canon &&
    !canon.world.archived &&
    (["author", "owner", "admin", "reviewer"].includes(canon.world.role) ||
      canon.world.superuser);
  const canSelfReview =
    canon &&
    !canon.world.archived &&
    canon.world.publicationPolicy?.mode === "unanimous";
  const records = canon?.records ?? [];
  const formatTick = useMemo(
    () => createCalendarFormatter(canon?.calendar),
    [canon?.calendar],
  );
  const staged = new Map([...catalog, ...records].map((r) => [r.id, r]));
  for (const op of operations) {
    if (op.action === "delete") staged.delete(op.id);
    else staged.set(op.id, op.record);
  }
  const editorRecords = [...staged.values()];
  return (
    <div
      className="wb-world"
      data-section={section}
      aria-busy={busy}
      onClick={(e) => {
        const a = e.target.closest?.('a[href^="#canon-"]');
        if (a) {
          e.preventDefault();
          const target = document.getElementById(
            a.getAttribute("href").slice(1),
          );
          if (target && section === "explore")
            target.scrollIntoView({ behavior: "auto" });
          else if (canon)
            void run(async () => {
              const recordId = a.getAttribute("href").slice("#canon-".length);
              const applied = new URLSearchParams(canonFilters);
              const params = new URLSearchParams({
                timeline: canon.timeline || applied.get("timeline"),
                revision: String(canon.revision),
              });
              if (applied.has("at")) params.set("at", applied.get("at"));
              setLinkedRecord(
                await api(
                  `${path}/records/${encodeURIComponent(recordId)}?${params}`,
                ),
              );
            });
        }
      }}
    >
      {error && (
        <p role="alert">
          {error} <button onClick={() => void run(reload)}>Retry world</button>
        </p>
      )}
      {!canon && !error && <p role="status">Loading published world…</p>}
      {canon && (
        <>
          <h2 ref={heading} tabIndex={-1}>
            {canon.world.name} · canon revision {canon.world.revision}
          </h2>
          <p className="wb-muted">
            Your role: {canon.world.role} · Drafts and story state remain
            separate from published canon.
          </p>
          {document.getElementById("world-header-search") &&
            createPortal(
              <button
                type="button"
                className="wb-header-search"
                aria-label="Search this world"
                title="Search this world"
                onClick={() => {
                  navigate("explore");
                  requestAnimationFrame(() => searchInput.current?.focus());
                }}
              >
                <svg
                  aria-hidden="true"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <circle cx="10" cy="10" r="7" />
                  <path d="M15 15l6 6" />
                </svg>
                <span>Search world</span>
              </button>,
              document.getElementById("world-header-search"),
            )}
          {canon.world.archived && (
            <p className="wb-archive-banner" role="status">
              This world is archived. You can browse its history; creating or
              publishing changes is paused.
              {(canon.world.role === "author" ||
                canon.world.role === "owner" ||
                canon.world.superuser) && (
                <button onClick={() => navigate("settings")}>
                  Open world administration to reopen
                </button>
              )}
            </p>
          )}
          <div className="wb-scope-bar">
            <WorldSyncStatus />
            {canon.offline && (
              <span className="wb-sync-status">
                Downloaded context · search and views cover this saved scope
                only
              </span>
            )}
            {section === "workspace" ? (
              <button
                className="wb-pin"
                aria-label="Change context"
                title="Explore published context"
                onClick={() => navigate("explore")}
              >
                <span ref={setPinHost} />
                <span aria-hidden="true">⌄</span>
              </button>
            ) : (
              <>
                <button
                  className="wb-return"
                  onClick={() =>
                    navigate("workspace", {
                      conversation: workspaceReturn.current?.conversation,
                    })
                  }
                  aria-label="Back to conversation"
                >
                  <span aria-hidden="true">←</span>{" "}
                  <span>Back to conversation</span>
                </button>
                {section !== "stories" && (
                  <span className="wb-section-pin">
                    {canon.timeline || timeline} · revision {canon.revision} ·{" "}
                    {new URLSearchParams(canonFilters).get("at") ?? "All times"}
                  </span>
                )}
              </>
            )}
            <button
              className="wb-review-link"
              title="Open the review queue"
              onClick={() => {
                setProposalFilter("review");
                navigate("drafts");
                requestAnimationFrame(() => reviewQueue.current?.focus());
              }}
            >
              Review ·{" "}
              {
                changes.filter((c) =>
                  ["ready_for_review", "approved"].includes(c.status),
                ).length
              }
              {moreLists.changes ? "+ loaded" : ""}
            </button>
            <button
              className="wb-nav-toggle"
              title="World navigation"
              aria-label="World navigation"
              aria-expanded={compact ? navOpen : !railCollapsed}
              aria-controls="world-navigation"
              onClick={() => {
                if (window.matchMedia?.("(max-width: 1100px)").matches)
                  setNavOpen((v) => !v);
                else setRailCollapsed((v) => !v);
              }}
            >
              <svg
                aria-hidden="true"
                width="22"
                height="22"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M3 6H21M3 12H21M3 18H21" />
              </svg>
            </button>
          </div>
          <div
            ref={layout}
            className={`wb-layout ${inspector ? "has-inspector" : ""} ${railCollapsed ? "rail-collapsed" : ""}`}
          >
            <nav
              ref={navigation}
              role={navOpen ? "dialog" : undefined}
              aria-modal={navOpen || undefined}
              tabIndex={-1}
              id="world-navigation"
              className={`wb-nav ${navOpen ? "is-open" : ""} ${railCollapsed ? "is-collapsed" : ""}`}
              aria-label="World"
            >
              <button
                className="wb-drawer-close"
                onClick={() => setNavOpen(false)}
              >
                Close navigation
              </button>
              {Object.entries(sections).map(([key, label]) => (
                <a
                  key={key}
                  href={worldHref(worldId, key)}
                  aria-current={section === key ? "page" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    navigate(key);
                  }}
                >
                  {label}
                </a>
              ))}
              <div ref={setHistoryHost} />
              <p className="wb-muted">Your role: {canon.world.role}</p>
            </nav>
            <div className="wb-main">
              <div hidden={section !== "workspace"}>
                <WorldWorkspace
                  email={email}
                  historyHost={historyHost}
                  pinHost={pinHost}
                  linkedConversation={linkedConversation}
                  onConversation={(conversation) =>
                    navigate("workspace", { conversation })
                  }
                  api={api}
                  path={path}
                  scope={{
                    worldId,
                    revision: canon.revision,
                    timeline:
                      canon.timeline ||
                      new URLSearchParams(canonFilters).get("timeline"),
                    at: new URLSearchParams(canonFilters).get("at") || "",
                    query: new URLSearchParams(canonFilters).get("q") || "",
                  }}
                  canon={canon}
                  canEdit={canEdit}
                  session={session}
                  prompt={prompt}
                  references={references}
                  onRemoveReference={(r) =>
                    setReferences((rows) => rows.filter((x) => x !== r))
                  }
                  onInspect={(source) => {
                    inspectorReturn.current = document.activeElement;
                    setInspector(source);
                  }}
                  onExplore={(source, conversation) => {
                    if (!source) return navigate("explore");
                    workspaceReturn.current = {
                      destination: "explore",
                      trigger: document.activeElement,
                      conversation,
                    };
                    inspectorReturn.current = heading.current;
                    navigate("explore", {
                      record: source.id,
                      revision: source.revision,
                      timeline: source.timeline,
                      at: source.at,
                      conversation,
                    });
                  }}
                  onStories={(text) => {
                    if (text)
                      setPremiseCandidate({
                        text,
                        revision: canon.revision,
                        timeline:
                          canon.timeline ||
                          new URLSearchParams(canonFilters).get("timeline"),
                      });
                    setSetupOpen(true);
                    setSceneOpen(false);
                    navigate("stories");
                  }}
                  onPremise={(value) => {
                    setPremiseCandidate(value);
                    setSetupOpen(true);
                    setSceneOpen(false);
                    navigate("stories");
                  }}
                  onPropose={async (
                    result,
                    candidateReason,
                    requestId,
                    candidateKey,
                  ) => {
                    const saved = await api(
                      `${path}/changes`,
                      {
                        id: requestId,
                        baseRevision: result.baseRevision,
                        reason: candidateReason,
                        operations: result.operations,
                      },
                      { candidateKey },
                    );
                    // A failed list refresh must not turn an acknowledged save into an uncertain write.
                    void reload().catch((e) => setError(e.message));
                    return saved;
                  }}
                  onReviewProposal={(id, conversation) => {
                    workspaceReturn.current = {
                      destination: "drafts",
                      trigger: document.activeElement,
                      conversation,
                    };
                    navigate("drafts", { proposal: id, conversation });
                  }}
                  onReviewStory={() => {
                    setReconcileTarget({ kind: "sessions", id: session.id });
                    navigate("drafts");
                  }}
                  onSaveTurn={(result, requestId) =>
                    saveTurn(
                      result.answer,
                      result.operations,
                      result,
                      requestId,
                    )
                  }
                  onEdit={async (result) => {
                    if (operations.length) {
                      setError(
                        "Save or remove your staged changes before opening another candidate.",
                      );
                      navigate("drafts");
                      return;
                    }
                    try {
                      const original = await api(
                        `${path}/canon?${new URLSearchParams({ revision: String(result.baseRevision), timeline: result.timeline, limit: "500" })}`,
                      );
                      // Fetch every affected before-state, even when it lies beyond the first page.
                      const before = {};
                      const differences = await Promise.all(
                        result.operations.map(async (op) => {
                          const recordId = op.id || op.record?.id;
                          const record = original.records.find(
                            (r) => r.id === recordId,
                          );
                          if (record) return [recordId, record];
                          if (original.total <= original.records.length)
                            return [recordId, null];
                          const response = await api(
                            `${path}/records/${encodeURIComponent(recordId)}?${new URLSearchParams({ revision: String(result.baseRevision), timeline: result.timeline })}`,
                          ).catch((error) => {
                            if (error.status === 404) return null;
                            throw error;
                          });
                          return [recordId, response?.record || null];
                        }),
                      );
                      for (const [key, value] of differences)
                        before[key] = value;
                      setOperations(
                        result.operations.map((op) => ({
                          ...op,
                          id: op.id || op.record?.id,
                        })),
                      );
                      setStagedRevision(result.baseRevision);
                      setStagedScope({
                        timeline: result.timeline,
                        at: result.at ?? "",
                      });
                      setStagedBefore(before);
                      setReason(result.answer.slice(0, 2000));
                      setCanon(original);
                      setTimeline(result.timeline);
                      setRevision(String(result.baseRevision));
                      setAt("");
                      setQuery("");
                      setCanonFilters(
                        new URLSearchParams({
                          timeline: result.timeline,
                          revision: String(result.baseRevision),
                          limit: "500",
                        }).toString(),
                      );
                      navigate("drafts");
                    } catch (e) {
                      setError(e.message);
                    }
                  }}
                />
              </div>
              <section
                hidden={section !== "explore"}
                aria-label="Explore canon"
              >
                {canon.world.capabilities?.establishedAccounts && (
                  <button onClick={() => navigate("drafts")}>
                    Establish an account / inspect established canon
                  </button>
                )}
                <fieldset disabled={busy}>
                  <legend>Wiki and history</legend>
                  <form
                    className="wb-explore-filters"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void run(() => reload(true));
                    }}
                  >
                    <label>
                      Search canon
                      <input
                        ref={searchInput}
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <label>
                      Record type
                      <select
                        value={recordKind}
                        onChange={(e) => setRecordKind(e.target.value)}
                      >
                        <option value="">All records</option>
                        {[
                          "entity",
                          "event",
                          "fact",
                          "relationship",
                          "source",
                          "type",
                          "timeline",
                          "world_settings",
                          "rule",
                        ].map((kind) => (
                          <option key={kind} value={kind}>
                            {humanLabel(kind)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <details className="wb-advanced-filters">
                      <summary>Timeline and history filters</summary>
                      <label>
                        Timeline
                        <input
                          value={timeline}
                          onChange={(e) => setTimeline(e.target.value)}
                        />
                      </label>
                      <label>
                        Historical revision
                        <input
                          type="number"
                          min="0"
                          placeholder="Current"
                          value={revision}
                          onChange={(e) => setRevision(e.target.value)}
                        />
                      </label>
                      <label>
                        Fictional time
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="-?[0-9]+"
                          value={at}
                          onChange={(e) => setAt(e.target.value)}
                          placeholder="All times"
                        />
                      </label>
                    </details>
                    {canon.world.semanticSearch && (
                      <label>
                        Search method
                        <select
                          value={searchMode}
                          disabled={!!recordKind}
                          onChange={(e) => setSearchMode(e.target.value)}
                        >
                          <option value="lexical">Words</option>
                          <option value="hybrid">
                            Words and meaning · uses AI allowance
                          </option>
                        </select>
                      </label>
                    )}
                    {recordKind && (
                      <p>Type filtering uses published canon word matches.</p>
                    )}
                    <button>Load canon</button>
                  </form>
                  <p>
                    Showing {records.length} of {canon.total} records at
                    revision {canon.revision}. Dates show when something is true
                    in this world.
                  </p>
                  <details>
                    <summary>Advanced date help</summary>
                    <p>
                      A record applies from its start up to, but not including,
                      its end.
                    </p>
                  </details>
                  {canon.mode === "hybrid" && (
                    <p>
                      Combined word matches and up to 100 meaning-based
                      candidates from current canon. Each search or additional
                      page uses one AI attempt.
                    </p>
                  )}
                  <WorldViews
                    records={records}
                    total={canon.total}
                    calendar={canon.calendar}
                    scope={{
                      revision: canon.revision,
                      timeline:
                        canon.timeline ||
                        new URLSearchParams(canonFilters).get("timeline"),
                      at: new URLSearchParams(canonFilters).get("at") || "",
                      query: new URLSearchParams(canonFilters).get("q") || "",
                    }}
                  />
                  <div className="world-records">
                    {records.map((r) => (
                      <article id={`canon-${r.id}`} key={r.id}>
                        <h3>
                          {r.label || r.id} <small>{humanLabel(r.kind)}</small>
                        </h3>
                        {r.attributes?.description && (
                          <p className="wb-prose">{r.attributes.description}</p>
                        )}
                        <p>
                          {r.subject && (
                            <a href={`#canon-${r.subject}`}>
                              {catalog.find((x) => x.id === r.subject)?.label ||
                                r.subject}
                            </a>
                          )}{" "}
                          {r.predicate}{" "}
                          {r.target && (
                            <a href={`#canon-${r.target}`}>
                              {catalog.find((x) => x.id === r.target)?.label ||
                                r.target}
                            </a>
                          )}{" "}
                          {r.value !== undefined &&
                            (r.valueType === "tick"
                              ? formatTick(r.value)
                              : String(r.value))}
                        </p>
                        {r.source && (
                          <p>
                            Source:{" "}
                            <a href={`#canon-${r.source}`}>
                              {catalog.find((x) => x.id === r.source)?.label ||
                                r.source}
                            </a>
                          </p>
                        )}
                        {r.from !== undefined && (
                          <p>
                            From {formatTick(r.from)}
                            {r.until !== undefined
                              ? ` until ${formatTick(r.until)} (exclusive)`
                              : " onwards"}
                          </p>
                        )}
                        {(r.fields || r.calendar) && (
                          <details>
                            <summary>Record structure and calendar</summary>
                            {r.fields && (
                              <p>
                                Fields:{" "}
                                {Object.entries(r.fields)
                                  .map(([k, v]) => `${k} (${v})`)
                                  .join(", ")}
                              </p>
                            )}
                            {r.calendar && (
                              <p>
                                Calendar: {r.calendar.name}. Epoch tick{" "}
                                {r.calendar.epochTick}, year{" "}
                                {r.calendar.epochYear}; {r.calendar.ticksPerDay}{" "}
                                ticks per day; {r.calendar.cycleYears}-year
                                cycle. Months:{" "}
                                {r.calendar.months
                                  .map(
                                    (m) =>
                                      `${m.name}: ${m.days} days${m.leapDays ? ` + ${m.leapDays} in leap years` : ""}`,
                                  )
                                  .join("; ")}
                                . Leap positions:{" "}
                                {r.calendar.leapYears?.join(", ") || "none"}.
                                Weekdays:{" "}
                                {r.calendar.weekdays?.join(", ") || "none"};
                                epoch position {r.calendar.weekdayAtEpoch}.
                              </p>
                            )}
                          </details>
                        )}
                        {r.kind === "world_settings" && (
                          <p>
                            Current publication policy:{" "}
                            {canon.world.publicationPolicy?.mode ||
                              "independent"}
                            . Configure administrative policy in World Settings.
                          </p>
                        )}
                        {r.attributes && (
                          <dl>
                            {Object.entries(r.attributes).map(
                              ([key, value]) =>
                                key !== "description" && (
                                  <div key={key}>
                                    <dt>{humanLabel(key)}</dt>
                                    <dd>{value}</dd>
                                  </div>
                                ),
                            )}
                          </dl>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setConnectionScope({
                              id: r.id,
                              revision: canon.revision,
                              timeline:
                                new URLSearchParams(canonFilters).get(
                                  "timeline",
                                ) || timeline,
                              at:
                                new URLSearchParams(canonFilters).get("at") ||
                                "",
                            })
                          }
                        >
                          Explore connections of {r.label || r.id}
                        </button>
                        {r.kind === "event" &&
                          canEdit &&
                          canon.world.capabilities?.establishedAccounts && (
                            <button
                              onClick={() => {
                                setEstablishedSeed({
                                  record: r,
                                  revision: canon.revision,
                                  timeline: canon.timeline || timeline,
                                });
                                navigate("drafts");
                              }}
                            >
                              Establish an account of {r.label || r.id}
                            </button>
                          )}
                        <span className="wb-status">
                          {r.kind === "established_account"
                            ? "Established account"
                            : "Published canon"}
                        </span>
                        <button
                          onClick={() => (
                            (inspectorReturn.current = document.activeElement),
                            setInspector({
                              worldId,
                              id: r.id,
                              revision: canon.revision,
                              at:
                                new URLSearchParams(canonFilters).get("at") ||
                                "",
                              timeline:
                                canon.timeline ||
                                new URLSearchParams(canonFilters).get(
                                  "timeline",
                                ),
                              at:
                                new URLSearchParams(canonFilters).get("at") ||
                                "",
                            })
                          )}
                        >
                          Inspect {r.label || r.id}
                        </button>
                        <button
                          onClick={() => {
                            const reference = {
                              worldId,
                              id: r.id,
                              label: r.label,
                              revision: canon.revision,
                              timeline:
                                canon.timeline ||
                                new URLSearchParams(canonFilters).get(
                                  "timeline",
                                ),
                            };
                            setReferences((rows) =>
                              [
                                ...rows.filter((x) => x.id !== r.id),
                                reference,
                              ].slice(-8),
                            );
                            setPrompt({
                              text: `Tell me about ${r.label || r.id}`,
                              intent: "ask",
                              scope: reference,
                            });
                            navigate("workspace");
                          }}
                        >
                          Ask AI about {r.label || r.id}
                        </button>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => {
                              editRecord(staged.get(r.id) || r);
                            }}
                          >
                            Edit {r.label || r.id}
                          </button>
                        )}
                        {canEdit &&
                          !["world_settings", "established_account"].includes(
                            r.kind,
                          ) && (
                            <button
                              type="button"
                              onClick={() =>
                                stage({ action: "delete", id: r.id })
                              }
                            >
                              Propose removal
                            </button>
                          )}
                      </article>
                    ))}
                  </div>
                </fieldset>
                {canon.records.length < canon.total && (
                  <button
                    disabled={busy}
                    onClick={() => void run(loadMoreCanon)}
                  >
                    Load more canon records
                  </button>
                )}
              </section>
              {connectionScope && (
                <WorldConnections
                  key={JSON.stringify(connectionScope)}
                  api={api}
                  path={path}
                  scope={connectionScope}
                  onExplore={setConnectionScope}
                  onClose={() => setConnectionScope(null)}
                />
              )}
              {linkedRecord && (
                <aside aria-label="Linked canon record">
                  <h3>{linkedRecord.record.label || linkedRecord.record.id}</h3>
                  <p>Revision {linkedRecord.revision}</p>
                  <RecordSummary record={linkedRecord.record} />
                  <details>
                    <summary>Record JSON</summary>
                    <pre>{JSON.stringify(linkedRecord.record, null, 2)}</pre>
                  </details>
                  {canEdit && (
                    <button
                      onClick={() =>
                        editRecord(linkedRecord.record, linkedRecord.revision)
                      }
                    >
                      Edit linked record
                    </button>
                  )}
                  <button onClick={() => setLinkedRecord(null)}>
                    Close linked record
                  </button>
                </aside>
              )}
              <section
                hidden={section !== "settings"}
                aria-label="World configuration"
              >
                <WorldConfiguration
                  record={
                    catalog.find((r) => r.kind === "world_settings") ||
                    records.find((r) => r.kind === "world_settings")
                  }
                  revision={canon.revision}
                  timelines={catalog.filter((r) => r.kind === "timeline")}
                  canEdit={canEdit}
                  onAdvanced={editRecord}
                  policy={canon.world.publicationPolicy}
                  onExplore={() => navigate("explore")}
                  onStage={(record, originalRevision) => {
                    if (originalRevision !== canon.revision)
                      throw new Error(
                        "Canon changed while you edited. Load the original revision or begin a fresh edit.",
                      );
                    if (
                      operations.length &&
                      stagedRevision !== originalRevision
                    )
                      throw new Error(
                        "Save or clear your earlier draft before editing configuration.",
                      );
                    stage({ action: "put", id: record.id, record });
                    setReason(`Update ${record.label}`);
                    navigate("drafts");
                  }}
                />
                <details>
                  <summary>Advanced timelines and branches</summary>
                  <WorldTimelineBranch
                    api={api}
                    path={path}
                    timeline={
                      canon.timeline ||
                      new URLSearchParams(canonFilters).get("timeline")
                    }
                    revision={canon.revision}
                    currentRevision={canon.world.revision}
                    canEdit={canEdit}
                    onSaved={reload}
                  />
                </details>
                {(canon.world.role === "author" ||
                  canon.world.role === "owner" ||
                  canon.world.superuser) && (
                  <details id="world-administration">
                    <summary>
                      World administration · members, publication and archive
                    </summary>
                    <WorldAdministration
                      api={api}
                      path={path}
                      world={canon.world}
                      onSaved={reload}
                    />
                  </details>
                )}
                <button onClick={() => navigate("drafts")}>
                  View configuration and publication history
                </button>
              </section>
              <section
                hidden={section !== "drafts"}
                aria-label="Drafts and proposals"
              >
                <fieldset
                  disabled={busy}
                  ref={reviewQueue}
                  tabIndex={-1}
                  className="wb-review-queue"
                >
                  <legend>Review queue</legend>
                  <details>
                    <summary>How approval works</summary>
                    <p>
                      {canon.world.publicationPolicy?.mode || "independent"}{" "}
                      publication policy ·{" "}
                      {canon.world.publicationPolicy?.requiredApprovals ?? 1}{" "}
                      required independent Author approval(s). Authors
                      collectively own this world. Unanimous policy requires
                      every current Author, including an Author proposer. Only
                      Administrators can explicitly override approval counts,
                      with an audited reason. Revision checks, validation and
                      established-account protection always apply.
                    </p>
                  </details>
                  <label>
                    Review reason
                    <input
                      value={reviewReason}
                      onChange={(e) => setReviewReason(e.target.value)}
                      maxLength={2000}
                    />
                  </label>
                  <label>
                    Filter proposals
                    <select
                      value={proposalFilter}
                      onChange={(e) => setProposalFilter(e.target.value)}
                    >
                      <option value="all">All proposals</option>
                      <option value="mine">My drafts</option>
                      <option value="review">Needs review</option>
                      <option value="conflicts">Conflicts</option>
                      <option value="published">Published</option>
                      <option value="rejected">Rejected</option>
                    </select>
                  </label>
                  {!changes.length && (
                    <p>
                      No proposals yet. Create one in conversation or use the
                      structured editor.
                    </p>
                  )}
                  {changes
                    .filter(
                      (c) =>
                        proposalFilter === "all" ||
                        (proposalFilter === "mine"
                          ? c.author === email && c.status === "draft"
                          : proposalFilter === "review"
                            ? ["ready_for_review", "approved"].includes(
                                c.status,
                              )
                            : proposalFilter === "conflicts"
                              ? c.baseRevision !== canon.world.revision &&
                                !["published", "rejected"].includes(c.status)
                              : c.status === proposalFilter),
                    )
                    .map((c) => (
                      <article key={c.id}>
                        <h3>{c.reason}</h3>
                        {!!c.establishedWarnings?.length && (
                          <aside>
                            <strong>Check established accounts</strong>
                            <p>
                              This proposal changes records referenced by the
                              following immutable accounts. Inspect potential
                              disagreement; semantic checks are advisory.
                            </p>
                            {c.establishedWarnings.map((r) => (
                              <RecordSummary key={r.id} record={r} />
                            ))}
                          </aside>
                        )}
                        <a
                          href={worldHref(worldId, "drafts", {
                            proposal: c.id,
                          })}
                        >
                          Link to proposal
                        </a>
                        {c.baseRevision !== canon.world.revision &&
                          !["published", "rejected"].includes(c.status) && (
                            <p role="status">
                              Conflict: canon has advanced. Compare and
                              reconcile before review.
                            </p>
                          )}
                        <p>
                          <span className="wb-status">
                            {humanLabel(c.status)}
                          </span>{" "}
                          · based on revision {c.baseRevision} · by {c.author}
                        </p>
                        <div
                          className="wb-proposal-summary"
                          aria-label="Proposed changes"
                        >
                          {c.operations.map((op, i) => (
                            <p key={i}>
                              {op.action === "delete" ? "Remove" : "Update"}{" "}
                              {op.record?.label ||
                                catalog.find((r) => r.id === op.id)?.label ||
                                op.id}
                              {op.record?.attributes &&
                                Object.entries(op.record.attributes).map(
                                  ([key, value]) => (
                                    <span key={key}>
                                      {" "}
                                      · {humanLabel(key)}: {value}
                                    </span>
                                  ),
                                )}
                            </p>
                          ))}
                        </div>
                        <details>
                          <summary>Advanced operation details</summary>
                          <pre>{JSON.stringify(c.operations, null, 2)}</pre>
                        </details>
                        <p>
                          {c.status === "published"
                            ? "Approvals at publication: "
                            : ""}
                          {c.approvals?.length ??
                            (c.status === "approved" ? 1 : 0)}{" "}
                          of{" "}
                          {c.status === "published"
                            ? c.requiredApprovals
                            : (c.effectiveRequiredApprovals ??
                              c.requiredApprovals ??
                              1)}{" "}
                          required approvals.
                        </p>
                        {c.reviews?.length > 0 && (
                          <ul aria-label={`Reviews for ${c.reason}`}>
                            {c.reviews.map((review, i) => (
                              <li key={i}>
                                {review.reviewer}: {review.decision} —{" "}
                                {review.reason}.
                                {review.superuserSelfReview &&
                                  " Superuser self-approval."}
                                {review.createdAt
                                  ? ` Reviewed ${review.createdAt}.`
                                  : " Legacy review; original time unavailable."}
                                {!review.eligible &&
                                  " Membership authority changed; this review cannot support a new publication."}
                              </li>
                            ))}
                          </ul>
                        )}
                        <button
                          onClick={() =>
                            setReconcileTarget({ kind: "changes", id: c.id })
                          }
                        >
                          Compare proposal with current canon
                        </button>
                        <ProposalFindings
                          onInspect={(source) => {
                            inspectorReturn.current = document.activeElement;
                            setInspector(source);
                          }}
                          api={api}
                          path={path}
                          change={c}
                          timeline={
                            canon.timeline ||
                            new URLSearchParams(canonFilters).get("timeline")
                          }
                          archived={canon.world.archived}
                        />
                        {c.status === "draft" &&
                          c.author === email &&
                          canEdit && (
                            <button
                              onClick={() =>
                                void run(async () => {
                                  await api(
                                    `${path}/changes/${c.id}/submit`,
                                    {},
                                  );
                                  await reload();
                                })
                              }
                            >
                              Submit for review
                            </button>
                          )}
                        {["ready_for_review", "approved"].includes(c.status) &&
                          (canReview ||
                            (canSelfReview && c.author === email)) &&
                          (c.author !== email || canSelfReview) &&
                          !c.reviews?.some(
                            (r) => r.reviewer === email && r.eligible,
                          ) &&
                          ["approved", "rejected"].map((decision) => (
                            <button
                              key={decision}
                              disabled={!reviewReason}
                              onClick={() =>
                                void run(async () => {
                                  await api(`${path}/changes/${c.id}/review`, {
                                    decision,
                                    reason: reviewReason,
                                  });
                                  await reload();
                                })
                              }
                            >
                              {decision === "approved" ? "Approve" : "Reject"}
                            </button>
                          ))}
                        {c.status === "draft" &&
                          !canEdit &&
                          !canon.world.archived && (
                            <p>
                              Only the author of this suggestion can submit
                              their own draft.
                            </p>
                          )}
                        {["ready_for_review", "approved"].includes(c.status) &&
                          c.author === email &&
                          !canSelfReview && (
                            <p>Another reviewer must review your proposal.</p>
                          )}
                        {c.status === "approved" && (
                          <p>
                            {c.baseRevision !== canon.world.revision
                              ? "Compare and reconcile with the latest canon before publishing."
                              : (c.approvals?.length ?? 1) <
                                  (c.requiredApprovals ?? 1)
                                ? "More human approvals are needed before publishing."
                                : "Publication is available to an authorized reviewer."}
                          </p>
                        )}
                        {(c.status === "approved" ||
                          c.publicationReady ||
                          (c.status === "ready_for_review" &&
                            canon.world.publicationPolicy?.mode ===
                              "direct")) &&
                          (canReview ||
                            (canSelfReview && c.author === email)) && (
                            <button
                              disabled={
                                c.baseRevision !== canon.world.revision ||
                                (c.publicationReady === undefined
                                  ? (c.approvals?.length ?? 1) <
                                    (c.requiredApprovals ?? 1)
                                  : !c.publicationReady)
                              }
                              onClick={() =>
                                void run(async () => {
                                  await api(
                                    `${path}/changes/${c.id}/publish`,
                                    {},
                                  );
                                  await reload();
                                })
                              }
                            >
                              Publish approved change
                            </button>
                          )}
                        {canon.world.superuser &&
                          ["ready_for_review", "approved"].includes(
                            c.status,
                          ) && (
                            <button
                              disabled={
                                canon.world.archived ||
                                !reviewReason ||
                                c.baseRevision !== canon.world.revision
                              }
                              onClick={() =>
                                void run(async () => {
                                  await api(`${path}/changes/${c.id}/publish`, {
                                    overrideReason: reviewReason,
                                  });
                                  await reload();
                                })
                              }
                            >
                              Publish with recorded Administrator override
                            </button>
                          )}
                        {c.reviewer && !c.reviews?.length && (
                          <p>
                            Reviewed by {c.reviewer}: {c.reviewReason}
                          </p>
                        )}
                      </article>
                    ))}
                  {listMore("changes", "proposals")}
                </fieldset>
                {canon.world.capabilities?.establishedAccounts && (
                  <WorldEstablished
                    seed={establishedSeed}
                    api={api}
                    path={path}
                    revision={canon.revision}
                    timeline={canon.timeline || timeline}
                    canEdit={canEdit}
                    onStage={(record, base, accountReason) => {
                      if (base !== canon.revision)
                        throw Error("Return to the original revision.");
                      stage({ action: "put", id: record.id, record });
                      setReason(accountReason);
                    }}
                  />
                )}
                <HistoryPanel
                  api={api}
                  path={path}
                  currentRevision={canon.world.revision}
                  canEdit={canEdit}
                  onSaved={reload}
                />
                {reconcileTarget && (
                  <ReconciliationPanel
                    key={`${reconcileTarget.kind}/${reconcileTarget.id}`}
                    api={api}
                    path={path}
                    target={reconcileTarget}
                    canEdit={canEdit}
                    onSaved={reload}
                    onClose={() => setReconcileTarget(null)}
                  />
                )}
                {canEdit && (
                  <fieldset disabled={busy}>
                    <legend>Structured editor</legend>
                    {section === "drafts" &&
                      (!operations.length || stagedRevision === canon.revision) && (
                        <WorldDocumentSource
                          key={canon.revision}
                          revision={canon.revision}
                          onStage={(record) =>
                            stage({ action: "put", id: record.id, record })
                          }
                        />
                      )}
                    <WorldRecordEditor
                      draftKey={`${path}/editor/${editing?.id || "new"}`}
                      revision={canon.revision}
                      key={editorKey}
                      record={editing}
                      onNew={() => {
                        setEditing(null);
                        setEditorKey((key) => key + 1);
                      }}
                      records={editorRecords}
                      timeline={
                        canon.timeline ||
                        new URLSearchParams(canonFilters).get("timeline")
                      }
                      onStage={(record) => {
                        if (editing && editingRevision !== canon.revision) {
                          setError(
                            "Load the edited record's original revision before staging it.",
                          );
                          return;
                        }
                        stage({ action: "put", id: record.id, record });
                      }}
                    />
                    <h3>Proposed changes</h3>
                    {operations.length > 0 && (
                      <p>
                        Draft based on revision {stagedRevision}. Refreshing
                        canon does not rebase staged changes.
                      </p>
                    )}
                    {operations.map((op) => (
                      <div key={op.id}>
                        <strong>
                          {op.action} {op.id}
                        </strong>
                        <details>
                          <summary>Before and after</summary>
                          <div className="world-diff">
                            <section>
                              <h4>Before</h4>
                              <RecordSummary record={stagedBefore[op.id]} />
                            </section>
                            <section>
                              <h4>After</h4>
                              <RecordSummary record={op.record} />
                            </section>
                          </div>
                        </details>
                        {op.record && (
                          <button
                            onClick={() =>
                              editRecord(op.record, stagedRevision)
                            }
                          >
                            Edit draft {op.record.label || op.id}
                          </button>
                        )}
                        <button
                          onClick={() =>
                            setOperations(
                              operations.filter((x) => x.id !== op.id),
                            )
                          }
                        >
                          Remove from draft
                        </button>
                      </div>
                    ))}
                    {operations.length > 0 &&
                      stagedScope &&
                      canon.world.capabilities?.changePreview && (
                        <WorldChangePreview
                          api={api}
                          path={path}
                          operations={operations}
                          scope={{
                            ...stagedScope,
                            worldId,
                            revision: stagedRevision,
                          }}
                          onInspect={(source) => {
                            inspectorReturn.current = document.activeElement;
                            setInspector(source);
                          }}
                        />
                      )}
                    <label>
                      Reason for change
                      <input
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        maxLength={2000}
                      />
                    </label>
                    <button
                      disabled={!operations.length || !reason}
                      onClick={() => void run(() => propose())}
                    >
                      Save draft proposal
                    </button>
                  </fieldset>
                )}
              </section>
              <section
                hidden={section !== "stories"}
                aria-label="Story library"
              >
                {sceneOpen && session ? (
                  <>
                    <WorldStoryScene
                      key={session.id}
                      api={api}
                      path={path}
                      worldId={worldId}
                      session={session}
                      turns={turns}
                      archived={canon.world.archived}
                      canEdit={canEdit}
                      onSaveTurn={(result, requestId) =>
                        saveTurn(
                          result.answer,
                          result.operations,
                          result,
                          requestId,
                        )
                      }
                      onInspect={(source) => {
                        inspectorReturn.current = document.activeElement;
                        setInspector(source);
                      }}
                      onReview={() => {
                        setReconcileTarget({
                          kind: "sessions",
                          id: session.id,
                        });
                        navigate("drafts");
                      }}
                      onLibrary={() => {
                        setSceneOpen(false);
                        setInspector(null);
                      }}
                      onWorkspace={() => {
                        setPrompt({
                          text: "Continue the story",
                          intent: "play",
                        });
                        navigate("workspace");
                      }}
                      moreTurns={listMore("turns", "turns")}
                    />
                    {canon.world.capabilities?.establishedAccounts && (
                      <button onClick={() => navigate("drafts")}>
                        Establish a witnessed story outcome
                      </button>
                    )}
                    {session.mode === "sandbox" && (
                      <p className="wb-status">
                        Sandbox · departures are provisional; normal validation
                        applies before publication.
                      </p>
                    )}
                    <a
                      href={worldHref(worldId, "stories", {
                        session: session.id,
                      })}
                    >
                      Link to story
                    </a>
                    <details>
                      <summary>Manual narration authoring</summary>
                      <p>
                        Write narration yourself and save it with any staged
                        provisional changes. This authoring control does not
                        process a player action.
                      </p>
                      {manualPin &&
                        (manualPin.id !== session.id ||
                          manualPin.version !== session.version) && (
                          <p role="alert">
                            Saved writing belongs to a different story version.
                            Inspect the current scene before continuing.{" "}
                            <button
                              onClick={() =>
                                setManualPin({
                                  id: session.id,
                                  version: session.version,
                                })
                              }
                            >
                              Reauthor for this story version
                            </button>
                          </p>
                        )}
                      {localSaved && <p role="status">Saved on this device</p>}
                      {localError && <p role="alert">{localError}</p>}
                      {canon.world.capabilities?.sandbox && (
                        <WorldSceneState
                          api={api}
                          path={path}
                          session={session}
                          value={scene}
                          onChange={(value) => {
                            setScene(value);
                            if (!manualPin)
                              setManualPin({
                                id: session.id,
                                version: session.version,
                              });
                          }}
                        />
                      )}
                      <label>
                        Next narration
                        <textarea
                          value={narration}
                          onChange={(e) => {
                            setTurnReceipt(null);
                            setNarration(e.target.value);
                            if (!manualPin)
                              setManualPin({
                                id: session.id,
                                version: session.version,
                              });
                          }}
                          maxLength={16000}
                        />
                      </label>
                      <button
                        disabled={busy || !narration || canon.world.archived}
                        onClick={() => void run(() => saveTurn())}
                      >
                        Save turn with staged changes
                      </button>
                      {turnReceipt?.sessionId === session.id && (
                        <p role="status">
                          {turnReceipt.local
                            ? "Turn saved on this device · check device sync status."
                            : "Turn saved as private session state."}
                        </p>
                      )}
                    </details>
                  </>
                ) : (
                  <>
                    <h2>Stories</h2>
                    <p className="wb-muted">
                      Resume a private story or begin with a published world.
                    </p>
                    <div className="wb-story-library">
                      {sessions.map((s) => (
                        <article key={s.id}>
                          <h3>{s.title}</h3>
                          <p>
                            Private session state · turn {s.version} · revision{" "}
                            {s.pinnedRevision}
                          </p>
                          <button
                            disabled={busy}
                            onClick={() =>
                              void run(async () =>
                                resume(await api(`${path}/sessions/${s.id}`)),
                              )
                            }
                          >
                            Resume {s.title}
                          </button>
                        </article>
                      ))}
                    </div>
                    {listMore("sessions", "stories")}
                    {!sessions.length && <p>No saved stories yet.</p>}
                    <button
                      disabled={canon.world.archived}
                      aria-expanded={setupOpen}
                      onClick={() => setSetupOpen((v) => !v)}
                    >
                      Create story
                    </button>
                    <button onClick={() => setSetupOpen(true)}>
                      Browse story definitions
                    </button>
                    <div hidden={!setupOpen}>
                      <WorldStorySetup
                        api={api}
                        path={path}
                        revision={canon.revision}
                        timeline={timeline}
                        archived={canon.world.archived}
                        premiseCandidate={premiseCandidate}
                        onStart={(s) =>
                          run(async () => {
                            await resume(s);
                            await reload();
                          })
                        }
                      />
                    </div>
                  </>
                )}
              </section>
            </div>
            {inspector && (
              <WorldInspector
                key={`${inspector.id}:${inspector.revision}:${inspector.timeline}`}
                api={api}
                path={path}
                scope={inspector}
                returnFocus={inspectorReturn}
                canEdit={canEdit}
                onClose={() => {
                  setInspector(null);
                  (inspectorReturn.current?.isConnected
                    ? inspectorReturn.current
                    : heading.current
                  )?.focus({ preventScroll: true });
                }}
                onEdit={editRecord}
                onAsk={(reference) => {
                  setReferences((rows) =>
                    [
                      ...rows.filter((r) => r.id !== reference.id),
                      reference,
                    ].slice(-8),
                  );
                  setPrompt({
                    text: `Tell me about ${reference.label || reference.id}`,
                    intent: "auto",
                    scope: reference,
                  });
                  setInspector(null);
                  navigate("workspace");
                }}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
