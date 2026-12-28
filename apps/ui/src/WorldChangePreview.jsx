import { useEffect, useState } from "react";
import { humanLabel } from "./worldWorkspace.js";

const pageSize = 6;

// JSONB may reorder object keys. Array order and value types remain meaningful.
function same(a, b) {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
  );
}

function describe(record) {
  if (!record) return "Absent";
  return (
    record.label ||
    [record.subject, record.predicate, record.target ?? record.value]
      .filter((v) => v != null)
      .join(" ") ||
    record.id
  );
}

function fields(value, path = []) {
  if (value && typeof value === "object" && Object.keys(value).length) {
    return Object.entries(value).flatMap(([key, child]) =>
      fields(child, [...path, key]),
    );
  }
  return path.length ? [[JSON.stringify(path), value]] : [];
}

function FieldChanges({ before, after, left, right }) {
  const original = new Map(fields(before ?? {}));
  const proposed = new Map(fields(after ?? {}));
  const keys = [...new Set([...original.keys(), ...proposed.keys()])].filter(
    (key) => key && !same(original.get(key), proposed.get(key)),
  );
  const value = (map, key) =>
    map.has(key)
      ? typeof map.get(key) === "object"
        ? JSON.stringify(map.get(key))
        : String(map.get(key)) || "Empty"
      : "Absent";
  if (!keys.length) return <p>No field changes.</p>;
  return keys.map((key) => {
    const path = JSON.parse(key);
    const operation = path[0] === "operations" && path.length > 1;
    const label = operation
      ? [
          `Edit ${Number(path[1]) + 1}`,
          ...path.slice(path[2] === "record" && path.length > 3 ? 3 : 2),
        ]
      : path;
    return (
      <div className="wb-impact-row" key={key}>
        <strong>
          {label
            .map((part, i) => (i === 0 ? humanLabel(part) : part))
            .join(" · ")}
        </strong>
        <div>
          <small>{left}</small>
          {value(original, key)}
        </div>
        <div>
          <small>{right}</small>
          {value(proposed, key)}
        </div>
      </div>
    );
  });
}

// Compare in operation order, including removals and repeated edits to one ID.
// This is entirely local. A draft may contain edits that were never submitted.
export function VersionComparison({ working, version }) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Compare with working edits</summary>
      {open && (
        <FieldChanges
          before={working}
          after={{ operations: version.operations, reason: version.reason }}
          left="Working edits"
          right="Saved version"
        />
      )}
    </details>
  );
}

function Change({ change, inspect }) {
  const { id, before, after } = change;
  return (
    <article>
      <h5>
        {before ? (after ? "Update" : "Remove") : "Add"} ·{" "}
        {describe(before ?? after)}
      </h5>
      <FieldChanges
        before={before}
        after={after}
        left="Published"
        right="Proposed"
      />
      {before && (
        <button onClick={() => inspect(id)}>Inspect original · {id}</button>
      )}
    </article>
  );
}

function VerifySaved({ api, path, id, preview }) {
  const [status, setStatus] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setStatus("");
    api(`${path}/changes/${encodeURIComponent(id)}/diff`)
      .then((saved) => {
        if (active)
          setStatus(
            saved.baseRevision === preview.baseRevision &&
              same(saved.records, preview.records)
              ? "match"
              : "different",
          );
      })
      .catch(() => {
        if (active) setStatus("failed");
      });
    return () => {
      active = false;
    };
  }, [api, path, id, preview, attempt]);
  if (status === "different")
    return (
      <p role="alert">
        The saved comparison differs from this preview. Review the saved
        proposal before submitting.
      </p>
    );
  if (status === "failed")
    return (
      <p role="alert">
        Could not verify the saved comparison.{" "}
        <button onClick={() => setAttempt((n) => n + 1)}>
          Retry comparison
        </button>
      </p>
    );
  return (
    <p role="status">
      {status === "match"
        ? "The saved proposal matches the preview."
        : "Checking the saved proposal…"}
    </p>
  );
}

export default function WorldChangePreview({
  api,
  path,
  scope,
  operations,
  onInspect,
  savedId,
  local,
}) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(null);
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const body = JSON.stringify({
    baseRevision: scope.revision,
    timeline: scope.timeline,
    ...(scope.at != null && scope.at !== "" ? { at: String(scope.at) } : {}),
    operations,
  });
  const offset = page?.body === body ? page.offset : 0;
  const current =
    result?.body === body && result.offset === offset ? result : null;
  const preview = current?.value;
  const inspect = (id) => onInspect({ ...scope, id });
  useEffect(() => {
    if (!open || savedId || local) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const request = JSON.parse(body);
        const value = await api(
          `${path}/changes/preview?limit=${pageSize}&offset=${offset}`,
          request,
          { signal: controller.signal },
        );
        if (
          value.baseRevision !== request.baseRevision ||
          value.timeline !== request.timeline ||
          String(value.at ?? "") !== String(request.at ?? "") ||
          !Array.isArray(value.records) ||
          !Array.isArray(value.related) ||
          !Array.isArray(value.outsideScope)
        )
          throw Error("Comparison unavailable for this scope.");
        if (!controller.signal.aborted) setResult({ body, offset, value });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ body, offset, error });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [api, path, body, open, offset, attempt, savedId, local]);
  if ((savedId || local) && !preview) return null;
  return (
    <section className="wb-impact" aria-label="Change preview">
      {!savedId && !local && (
        <button
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setResult(null);
            setPage(null);
          }}
        >
          {open ? "Close preview" : "Preview consequences"}
        </button>
      )}
      {open && (
        <>
          <p className="wb-muted">
            Revision {scope.revision} · {scope.timeline}
            {scope.at != null && scope.at !== "" && ` · time ${scope.at}`}.{" "}
            {savedId || local
              ? "Preview at save time."
              : "Edits update this server check while open. Nothing is saved or sent to AI."}
          </p>
          {!current && (
            <p role="status">Checking changes against published canon…</p>
          )}
          {current?.error && (
            <p role="alert">
              Could not check this draft. {current.error.message}{" "}
              <button
                onClick={() => {
                  setResult(null);
                  setAttempt((n) => n + 1);
                }}
              >
                Retry preview
              </button>
            </p>
          )}
          {preview && (
            <>
              {preview.baseRevision !== preview.currentRevision ? (
                <p role="alert">
                  Canon has reached revision {preview.currentRevision}. This
                  draft still uses revision {preview.baseRevision}. Compare it
                  with the latest canon before preparing a fresh proposal.
                </p>
              ) : preview.validationError ? (
                <p role="alert">Rule violation · {preview.validationError}</p>
              ) : (
                <p role="status">
                  Draft rules passed at revision {preview.baseRevision}. Review
                  and publication remain separate.
                </p>
              )}
              {preview.outsideScope.length > 0 && (
                <p role="note">
                  Outside this timeline or time ·{" "}
                  {preview.outsideScope.join(", ")}. These edits are excluded
                  from the visible comparison.
                </p>
              )}
              {!preview.records.length && (
                <p>No visible changes at this pin.</p>
              )}
              {preview.records.map((c) => (
                <Change key={c.id} change={c} inspect={inspect} />
              ))}
              <h5>Published dependencies · {preview.total}</h5>
              <p className="wb-muted">
                Check these links for possible consequences. They do not change
                automatically. Unrecorded narrative implications may be missing.
              </p>
              {preview.related.map((r) => (
                <div key={r.id} className="wb-chips">
                  <button onClick={() => inspect(r.id)}>
                    {humanLabel(r.kind)} · {describe(r)}
                  </button>
                  {r.source && (
                    <button onClick={() => inspect(r.source)}>
                      Source · {r.source}
                    </button>
                  )}
                </div>
              ))}
              {offset > 0 && (
                <button
                  onClick={() => setPage({ body, offset: offset - pageSize })}
                  disabled={!!savedId || local}
                >
                  Previous dependencies
                </button>
              )}
              {offset + preview.related.length < preview.total && (
                <button
                  onClick={() => setPage({ body, offset: offset + pageSize })}
                  disabled={!!savedId || local}
                >
                  More dependencies
                </button>
              )}
              {savedId && !local && !preview.outsideScope.length && (
                <VerifySaved
                  api={api}
                  path={path}
                  id={savedId}
                  preview={preview}
                />
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
