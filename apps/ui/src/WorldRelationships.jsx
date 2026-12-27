import { useEffect, useRef, useState } from "react";
import { pinParams } from "./worldWorkspace.js";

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

export default function WorldRelationships({
  api,
  path,
  scope,
  initialId,
  focusOnOpen = false,
  choices = [],
  onInspect,
  onExplore,
  onClose,
}) {
  const [trail, setTrail] = useState([{ id: initialId, offset: 0 }]);
  const { id, offset } = trail.at(-1);
  const heading = useRef(null);
  useEffect(() => {
    if (focusOnOpen) heading.current?.focus();
  }, [focusOnOpen]);
  const params = pinParams(scope);
  params.set("kind", "relationship");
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
  const page = (start) =>
    select([...trail.slice(0, -1), { id, offset: start }]);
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
          {data.total === 0 ? (
            <p>No published relationships at this revision and time.</p>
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
