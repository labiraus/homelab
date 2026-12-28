import { useEffect, useRef, useState } from "react";
import WorldPrivateDrafts from "./WorldPrivateDrafts.jsx";
import { VersionComparison } from "./WorldChangePreview.jsx";
import {
  candidateLibrary,
  deviceActor,
  discardRecovery,
  downloadWriting,
  exportCandidate,
  importCandidate,
  keepCandidate,
  offlineEnabled,
  onDeviceChange,
  registerLocalWriter,
  writeRecovery,
} from "./worldOffline.js";

// One read per world, independent of message count. A late read must not
// restore an earlier account's versions or roll back a synchronization update.
export function useCandidateLibrary(path, email) {
  const [state, setState] = useState(null);
  const account = email?.trim().toLowerCase();
  useEffect(() => {
    let revision = 0;
    async function load(topic) {
      if (topic === "writing") return;
      const read = ++revision;
      if (!offlineEnabled() || deviceActor() !== account) {
        setState(null);
        return;
      }
      try {
        const entries = await candidateLibrary(path);
        if (read === revision) setState({ path, account, entries });
      } catch (error) {
        if (read === revision)
          setState({ path, account, error: error.message });
      }
    }
    void load();
    const stop = onDeviceChange(load);
    return () => {
      revision++;
      stop();
    };
  }, [account, path]);
  if (!offlineEnabled() || deviceActor() !== account) return null;
  return state?.account === account && state.path === path
    ? state
    : { loading: true };
}

const states = {
  queued: "Waiting to sync",
  synced: "Synced",
  conflict: "Needs reconciliation",
  invalid: "Invalid draft",
  denied: "Access denied",
  "sign-in": "Sign in to sync",
};

function useRecovery(account, name, id, edits) {
  const [result, setResult] = useState(null);
  const started = useRef(false);
  useEffect(() => {
    if (!edits && !started.current) return;
    started.current = true;
    let active = true;
    const pending = writeRecovery(
      account,
      name,
      id,
      edits && JSON.parse(edits),
    );
    const stop = registerLocalWriter(() => pending);
    pending.then(
      () => {
        if (active) setResult({ edits });
      },
      (error) => {
        if (active) setResult({ edits, error: error.message });
      },
    );
    return () => {
      active = false;
      stop();
    };
  }, [account, name, id, edits]);
  if (result?.edits === edits && result?.error)
    return (
      <p role="alert">
        Could not update device recovery. {result.error} Copy your edits before
        leaving.
      </p>
    );
  if (!edits) return null;
  return (
    <p role="status" className="wb-sync-status">
      {result?.edits === edits
        ? "Recovery copy saved on this device."
        : "Saving a recovery copy…"}
    </p>
  );
}

export default function WorldCandidateVersions({
  account,
  name,
  original,
  sync,
  syncEnabled = false,
  versions = [],
  recoveries = [],
  proposals = [],
  operations,
  reason,
  detail,
  disabled,
  saved,
  onRestore,
  onReview,
}) {
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [slot] = useState(() => crypto.randomUUID());
  const copies = recoveries.filter((v) => v.id !== slot);
  const working = { operations, reason };
  const edits = JSON.stringify({ ...working, detail });
  const matches = (v) =>
    edits ===
    JSON.stringify({
      operations: v.operations,
      reason: v.reason,
      detail: v.detail,
    });
  const needsCopy =
    !saved &&
    operations.length &&
    !matches({ operations: original, reason: "" }) &&
    !versions.some(matches) &&
    !copies.some(matches) &&
    !proposals.some((item) => matches(item.body));
  const recovery = useRecovery(account, name, slot, needsCopy ? edits : null);
  async function act(action) {
    setSaving(true);
    setNotice("");
    setError("");
    try {
      setNotice(await action());
    } catch (e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="wb-versions" aria-label="Device versions">
      {recovery}
      {copies.map((copy) => (
        <article key={copy.id}>
          <strong>
            Recovery copy · {new Date(copy.createdAt).toLocaleString()}
          </strong>
          <p>
            {copy.operations.map((op) => op.record?.label || op.id).join(", ")}
          </p>
          {copy.reason && <p>{copy.reason}</p>}
          {copy.detail && (
            <p>
              Unapplied fields ·{" "}
              {copy.detail.draft.label || copy.detail.draft.id}. Restore to
              resume editing. The comparison shows applied edits only.
            </p>
          )}
          <VersionComparison working={working} version={copy} />
          <p className="wb-muted">
            Restoring replaces your working edits. Keep a version first to
            preserve them.
          </p>
          <button
            disabled={disabled || saving}
            onClick={() => {
              onRestore(copy);
              setNotice("Recovered working edits. No proposal was sent.");
              setError("");
            }}
          >
            Restore working edits
          </button>
          <button
            disabled={disabled || saving}
            onClick={() => {
              if (!window.confirm("Remove this recovery copy from the device?"))
                return;
              void act(async () => {
                await discardRecovery(account, copy);
                return "Recovery copy removed.";
              });
            }}
          >
            Discard recovery copy
          </button>
        </article>
      ))}
      {!saved && (
        <button
          onClick={() =>
            act(async () => {
              await keepCandidate(name, operations, reason);
              return "Version kept on this device.";
            })
          }
          disabled={disabled || saving || !operations.length}
        >
          Keep version on this device
        </button>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p role="alert">Could not complete the version action. {error}</p>
      )}
      <details>
        <summary>Device versions · {versions.length}</summary>
        {sync && (
          <WorldPrivateDrafts
            {...sync}
            account={account}
            name={name}
            enabled={syncEnabled}
            working={working}
            versions={versions}
            disabled={disabled || saving}
            onRestore={onRestore}
          />
        )}
        <p className="wb-muted">
          To move one version, export it and open this same answer on your other
          device. The file contains your account, edits and reason in plain
          text. Keep it private. Importing adds a copy. Restore it separately to
          replace your working edits without submitting a proposal.
        </p>
        <label>
          Import a version for this answer
          <input
            type="file"
            accept="application/json,.json"
            disabled={disabled || saving}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              const account = deviceActor();
              void act(async () => {
                const text = await file.text();
                if (account !== deviceActor()) throw Error("Account changed.");
                return (await importCandidate(name, text))
                  ? "Version imported. Working edits are unchanged."
                  : "This version is already on this device.";
              });
            }}
          />
        </label>
        {versions.map((v, i) => (
          <article key={v.id}>
            <strong>
              Version {versions.length - i} ·{" "}
              {new Date(v.createdAt).toLocaleString()}
            </strong>
            <p>
              {v.operations.map((op) => op.record?.label || op.id).join(", ")}
            </p>
            {v.reason && <p>{v.reason}</p>}
            <VersionComparison working={working} version={v} />
            <button
              disabled={disabled || saving}
              onClick={() => {
                onRestore(v);
                setNotice("Restored as an unsaved working copy.");
                setError("");
              }}
            >
              Restore version {versions.length - i}
            </button>
            <button
              disabled={disabled || saving}
              onClick={() =>
                act(async () => {
                  const text = await exportCandidate(name, v.id);
                  downloadWriting(`worldbuilder-version-${v.id}.json`, text);
                  return "Version exported. Keep the file private.";
                })
              }
            >
              Export version {versions.length - i}
            </button>
          </article>
        ))}
      </details>
      {proposals.map((item) => (
        <div key={item.id}>
          <p>
            Proposal · {item.body.reason} ·{" "}
            {states[item.status] || "Check sync status"}
          </p>
          {item.status === "synced" && onReview && (
            <button onClick={() => onReview(item.id)}>
              Open linked proposal
            </button>
          )}
          <button
            disabled={disabled || saving}
            onClick={() => {
              onRestore(item.body);
              setNotice(
                "Copied the saved edits. Saving again creates a separate proposal.",
              );
            }}
          >
            Use saved edits in a new draft
          </button>
        </div>
      ))}
    </section>
  );
}
