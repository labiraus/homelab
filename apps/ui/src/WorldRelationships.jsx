import { useEffect, useRef, useState } from "react";
import { loadLocalDraft, saveLocalDraft } from "./worldOffline.js";
import { pinParams, relationshipWords } from "./worldWorkspace.js";

const pageSize = 4;

// A change of entity, page or pin must never leave the prior result actionable.
function usePage(api, url) {
  const [response, setResponse] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!url) return;
    let active = true;
    const controller = new AbortController();
    api(url, undefined, { signal: controller.signal }).then(
      (data) => {
        if (active) setResponse({ url, data });
      },
      (error) => {
        if (active) setResponse({ url, error });
      },
    );
    return () => {
      active = false;
      controller.abort();
    };
  }, [api, url, attempt]);
  return {
    ...(response?.url === url ? response : {}),
    retry() {
      setResponse(null);
      setAttempt((n) => n + 1);
    },
  };
}

function EntitySearch({ api, path, scope, onChoose }) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(null);
  const params = pinParams(scope);
  params.set("kind", "entity");
  params.set("limit", "8");
  if (search) {
    params.set("q", search.text);
    params.set("offset", String(search.offset));
  }
  const { data, error, retry } = usePage(
    api,
    search && `${path}/canon?${params}`,
  );
  return (
    <div>
      <form
        className="wb-chips"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch({ text: query.trim(), offset: 0 });
        }}
      >
        <input
          aria-label="Find a relationship subject"
          placeholder="Entity name or ID"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSearch(null);
          }}
        />
        <button>Find entity</button>
      </form>
      {error && (
        <p role="alert">
          {error.message} <button onClick={retry}>Retry search</button>
        </p>
      )}
      {search && !data && !error && <p role="status">Finding entities…</p>}
      {data && (
        <div className="wb-chips">
          {data.records.length === 0 && (
            <p>No matching entities at this pin.</p>
          )}
          {data.records.map((r) => (
            <button key={r.id} onClick={() => onChoose(r.id)}>
              {r.label} ({r.id})
            </button>
          ))}
          {search.offset > 0 && (
            <button
              onClick={() =>
                setSearch({ ...search, offset: search.offset - 8 })
              }
            >
              Previous matches
            </button>
          )}
          {search.offset + data.records.length < data.total && (
            <button
              onClick={() =>
                setSearch({ ...search, offset: search.offset + 8 })
              }
            >
              More matches
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const filters = ["direction", "predicate", "neighborType"];

// Match two explicit question forms against this pin's published choices.
// Never guess an ID from prose or silently narrow an answer.
function influenceFilter(question, data) {
  if (!question) return;
  const text = relationshipWords(question).replace(/^show me /, "");
  const incoming = text.match(/^(?:which|what) (.+) influences? (.+)$/);
  const outgoing = text.match(/^(?:which|what) (.+) does (.+) influence$/);
  if (Boolean(incoming) === Boolean(outgoing)) return;
  const [, type, name] = incoming || outgoing;
  const focus = relationshipWords(data.labels[data.recordId]);
  if (!focus || (name !== focus && name !== `the ${focus}`)) return;
  const predicates = data.predicates.filter((p) => /^influences?$/i.test(p));
  const types = Object.entries(data.neighborTypes).filter(([, label]) => {
    const word = relationshipWords(label);
    return word && (word === type || `${word}s` === type);
  });
  if (predicates.length !== 1 || types.length !== 1) return;
  return {
    direction: incoming ? "incoming" : "outgoing",
    predicate: predicates[0],
    neighborType: types[0][0],
  };
}

function EdgeFilters({ data, selected, onApply }) {
  const active = filters.some((key) => selected[key]);
  return (
    <details className="wb-edge-filters" open={active}>
      <summary>Filter relationships{active ? " · filtered" : ""}</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const values = Object.fromEntries(new FormData(event.currentTarget));
          onApply(values);
        }}
      >
        <label>
          Direction
          <select name="direction" defaultValue={selected.direction}>
            <option value="">Both directions</option>
            <option value="incoming">Incoming</option>
            <option value="outgoing">Outgoing</option>
          </select>
        </label>
        <label>
          Relationship
          <select name="predicate" defaultValue={selected.predicate}>
            <option value="">All relationships</option>
            {data.predicates.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label>
          Other entity type
          <select name="neighborType" defaultValue={selected.neighborType}>
            <option value="">All types</option>
            {Object.entries(data.neighborTypes)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name} ({id})
                </option>
              ))}
          </select>
        </label>
        <div className="wb-chips">
          <button>Apply filters</button>
          {active && (
            <button type="button" onClick={() => onApply({})}>
              Clear filters
            </button>
          )}
        </div>
      </form>
    </details>
  );
}

// A bookmark contains identifiers and paging choices only. Recover all names
// and edges through the same authorized reads as a new view.
function Bookmark({ name, trail, ready, onSelect }) {
  const [saved, setSaved] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    loadLocalDraft(name)
      .then((value) => {
        if (!active || !value) return;
        if (
          !Array.isArray(value) ||
          !value.length ||
          !value.every(
            (step) =>
              step &&
              (!step.id || /^[a-zA-Z0-9_-]{1,64}$/.test(step.id)) &&
              Number.isSafeInteger(step.offset) &&
              step.offset >= 0 &&
              step.offset % pageSize === 0 &&
              filters.every(
                (key) => step[key] == null || typeof step[key] === "string",
              ),
          )
        )
          throw Error("The saved selection cannot be read.");
        setSaved(value);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [name]);
  async function keep() {
    setBusy(true);
    setError("");
    try {
      await saveLocalDraft(name, trail);
      setSaved(trail);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="wb-chips">
        {ready && (
          <button disabled={busy} onClick={keep}>
            Keep view on this device
          </button>
        )}
        {saved &&
          (saved === trail ? (
            <span role="status">View kept on this device.</span>
          ) : (
            <button disabled={busy} onClick={() => onSelect(saved)}>
              Resume saved view
            </button>
          ))}
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

export default function WorldRelationships({
  api,
  path,
  scope,
  initialId,
  question,
  focusOnOpen = false,
  bookmark,
  choices = [],
  onInspect,
  onExplore,
  onClose,
}) {
  const [trail, setTrail] = useState([{ id: initialId, offset: 0 }]);
  const selected = trail.at(-1);
  const { id, offset } = selected;
  const heading = useRef(null);
  useEffect(() => {
    if (focusOnOpen) heading.current?.focus();
  }, [focusOnOpen]);
  const params = pinParams(scope);
  params.set("kind", "relationship");
  for (const key of filters) if (selected[key]) params.set(key, selected[key]);
  params.set("limit", String(pageSize));
  params.set("offset", String(offset));
  const { data, error, retry } = usePage(
    api,
    id && `${path}/records/${encodeURIComponent(id)}/connections?${params}`,
  );
  const ready =
    data &&
    data.recordId === id &&
    data.revision === scope.revision &&
    data.timeline === scope.timeline &&
    Object.hasOwn(data.labels ?? {}, id);
  const label = (key) =>
    Object.hasOwn(data.labels, key) ? data.labels[key] : key;
  const select = (next) => {
    setTrail(next);
    heading.current?.focus();
  };
  const focus = (key) => select([...trail, { id: key, offset: 0 }]);
  const applyFilters = (values) =>
    select([...trail.slice(0, -1), { id, offset: 0, ...values }]);
  const canFilter = ready && Array.isArray(data.predicates) && data.neighborTypes;
  const suggestion =
    canFilter &&
    trail.length === 1 &&
    id === initialId &&
    !filters.some((key) => selected[key]) &&
    influenceFilter(question, data);
  const page = (start) =>
    select([...trail.slice(0, -1), { ...selected, offset: start }]);
  const inspect = (key) => onInspect({ ...scope, id: key });
  const endpoint = (key) =>
    key === id ? (
      <strong>{label(key)}</strong>
    ) : (
      <button
        disabled={!Object.hasOwn(data.labels, key)}
        aria-label={`Focus on ${label(key)}`}
        onClick={() => focus(key)}
      >
        {label(key)}
      </button>
    );
  return (
    <section className="wb-relations" aria-label="Focused relationships">
      <div className="wb-chips">
        <h4 tabIndex={-1} ref={heading}>
          {ready ? `Relationships of ${label(id)}` : "Find relationships"}
        </h4>
        {onClose && <button onClick={onClose}>Close relationships</button>}
      </div>
      <p className="wb-muted">
        Published canon · revision {scope.revision} · {scope.timeline}
        {params.has("at") && ` · time ${params.get("at")}`}
      </p>
      {bookmark && (
        <Bookmark
          key={bookmark}
          name={bookmark}
          trail={trail}
          ready={ready}
          onSelect={select}
        />
      )}
      {trail.length > 1 && (
        <button onClick={() => select(trail.slice(0, -1))}>
          ← Previous focus
        </button>
      )}
      {!id && (
        <>
          {choices.length > 0 && (
            <>
              <p>Which entity should the graph focus on?</p>
              <div className="wb-chips">
                {choices.map((r) => (
                  <button key={r.id} onClick={() => focus(r.id)}>
                    {r.label} ({r.id})
                  </button>
                ))}
              </div>
            </>
          )}
          <EntitySearch api={api} path={path} scope={scope} onChoose={focus} />
        </>
      )}
      {id && !data && !error && <p role="status">Loading relationships…</p>}
      {(error || (data && !ready)) && (
        <p role="alert">
          {error?.message || "Relationships are unavailable for this scope."}{" "}
          <button onClick={retry}>Retry relationships</button>
        </p>
      )}
      {id && !ready && <button onClick={() => focus("")}>Change focus</button>}
      {ready && (
        <>
          <div className="wb-chips">
            <button onClick={() => inspect(id)}>Inspect {label(id)}</button>
            {onExplore && (
              <button onClick={() => onExplore({ ...scope, id })}>
                Open in Explore
              </button>
            )}
            <button onClick={() => focus("")}>Change focus</button>
          </div>
          {suggestion && (
            <button type="button" onClick={() => applyFilters(suggestion)}>
              Filter to {suggestion.direction} {suggestion.predicate} ·{" "}
              {data.neighborTypes[suggestion.neighborType]}
            </button>
          )}
          {canFilter && (
            <EdgeFilters
              data={data}
              selected={selected}
              onApply={applyFilters}
            />
          )}
          {data.total === 0 ? (
            <p>
              {filters.some((key) => selected[key])
                ? "No relationships match these filters."
                : "No published relationships at this revision and time."}
            </p>
          ) : (
            <p className="wb-muted" role="status">
              {data.total === 1
                ? "1 direct relationship"
                : `${offset + 1}–${offset + data.records.length} of ${data.total} direct relationships`}
            </p>
          )}
          <ul>
            {data.records.map((edge) => (
              <li key={edge.id}>
                <div className="wb-edge">
                  {endpoint(edge.subject)}
                  <button
                    className="wb-predicate"
                    aria-label={`Inspect ${edge.predicate} from ${label(edge.subject)} to ${label(edge.target)}`}
                    onClick={() => inspect(edge.id)}
                  >
                    {edge.predicate}
                  </button>
                  {endpoint(edge.target)}
                </div>
                <button
                  className="wb-edge-source"
                  onClick={() => inspect(edge.source)}
                  disabled={!Object.hasOwn(data.labels, edge.source)}
                >
                  Source · {label(edge.source)}
                </button>
              </li>
            ))}
          </ul>
          {offset > 0 && (
            <button onClick={() => page(offset - pageSize)}>
              Previous relationships
            </button>
          )}
          {offset + data.records.length < data.total && (
            <button onClick={() => page(offset + pageSize)}>
              More relationships
            </button>
          )}
        </>
      )}
    </section>
  );
}
