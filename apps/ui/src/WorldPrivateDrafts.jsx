import { useEffect, useState } from "react";
import { deviceActor, offlineEnabled, setPrivateSync } from "./worldOffline.js";
import { VersionComparison } from "./WorldChangePreview.jsx";

function comparable(value) {
  return JSON.stringify(value, (_, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(
          Object.keys(item)
            .sort()
            .map((k) => [k, item[k]]),
        )
      : item,
  );
}

// Keep this out of the ordinary proposal queue and offline response cache.
// A server deletion survives any retries from disconnected browsers.
async function synchronize(request, local) {
  const remote = new Map();
  let offset = 0;
  for (;;) {
    const { items, more } = await request({ action: "list" }, offset);
    if (!Array.isArray(items) || (more && !items.length))
      throw Error("Could not read private versions.");
    for (const { id, version } of items) remote.set(id, version);
    if (!more) break;
    offset += items.length;
  }
  let conflict = false;
  for (const [id, version] of local) {
    if (remote.has(id)) {
      const old = remote.get(id);
      if (old && comparable(old) !== comparable(version)) conflict = true;
      continue;
    }
    await request({ action: "keep", id, version });
    remote.set(id, version);
  }
  const copies = [...remote].filter(([, v]) => v !== null);
  copies.sort((a, b) => b[1].createdAt - a[1].createdAt);
  return { copies, conflict };
}

export default function WorldPrivateDrafts({
  account,
  name,
  api,
  route,
  scope,
  versions,
  working,
  enabled,
  disabled,
  onRestore,
}) {
  const [refresh, setRefresh] = useState(0);
  const [browsing, setBrowsing] = useState(false);
  const visible = enabled || browsing;
  const [library, setLibrary] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { revision, timeline, at } = scope;
  const local = JSON.stringify(
    (enabled ? versions : []).map(({ id, operations, reason, createdAt }) => [
      id,
      { operations, reason, createdAt },
    ]),
  );
  function reload() {
    setRefresh((n) => n + 1);
  }
  useEffect(() => {
    if (!visible) return;
    window.addEventListener("online", reload);
    window.addEventListener("focus", reload);
    return () => {
      window.removeEventListener("online", reload);
      window.removeEventListener("focus", reload);
    };
  }, [visible]);
  useEffect(() => {
    setLibrary(null);
    setError("");
    if (!visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function request(body, offset) {
      signal.throwIfAborted();
      if (deviceActor() !== account || !offlineEnabled())
        throw Error("Account changed.");
      const query = offset === undefined ? "" : `?limit=10&offset=${offset}`;
      return api(
        route + query,
        { ...body, account, revision, timeline, at },
        { onlineOnly: true, signal },
      );
    }
    synchronize(request, JSON.parse(local)).then(
      (result) => {
        if (!signal.aborted) setLibrary(result);
      },
      (e) => {
        if (!signal.aborted) setError(e.message);
      },
    );
    return () => controller.abort();
  }, [
    api,
    route,
    account,
    enabled,
    visible,
    revision,
    timeline,
    at,
    local,
    refresh,
  ]);

  async function change(action) {
    setBusy(true);
    setError("");
    try {
      if (deviceActor() !== account || !offlineEnabled())
        throw Error("Account changed.");
      await action();
    } catch (e) {
      setLibrary(null);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="Private version sync">
      <p>
        Sync all kept versions of this answer, including future ones, to your
        account. Only you can read them while you are a member. Server copies
        stay until you delete them. Turning sync off keeps existing copies.
        Recovery copies and proposal receipts stay on this device.
      </p>
      <button
        disabled={busy || disabled}
        onClick={() =>
          change(async () => {
            await setPrivateSync(account, name, !enabled);
            setBrowsing(false);
          })
        }
      >
        {enabled
          ? "Turn off private sync"
          : "Enable private sync for this answer"}
      </button>
      {!enabled && (
        <button disabled={busy} onClick={() => setBrowsing(!browsing)}>
          {browsing
            ? "Hide private versions"
            : "View private versions without uploading"}
        </button>
      )}
      {visible && (
        <button disabled={busy} onClick={reload}>
          Refresh private versions
        </button>
      )}
      {error && (
        <p role="alert">
          {enabled
            ? "Private sync paused."
            : "Could not manage private versions."}{" "}
          {error} Your device versions are unchanged.
        </p>
      )}
      {visible && !library && !error && (
        <p role="status">Checking private versions…</p>
      )}
      {visible && library && (
        <>
          <p role="status">Private server versions · {library.copies.length}</p>
          {library.conflict && (
            <p role="alert">
              A version ID has different edits. Both copies remain available.
              Keep a new version to sync your local edits separately.
            </p>
          )}
          {library.copies.map(([id, v]) => (
            <article key={id}>
              <strong>
                Private · {new Date(v.createdAt).toLocaleString()}
              </strong>
              <p>
                {v.operations.map((op) => op.record?.label || op.id).join(", ")}
              </p>
              <p>{v.reason}</p>
              <VersionComparison working={working} version={v} />
              <button
                disabled={disabled || busy}
                onClick={() => onRestore({ ...v, recovery: true })}
              >
                Restore private version
              </button>
              <button
                disabled={busy || disabled}
                onClick={() => {
                  if (
                    !window.confirm(
                      "Delete this private server version? Copies on devices and exported files will remain.",
                    )
                  )
                    return;
                  void change(async () => {
                    await api(
                      route,
                      { action: "delete", id, account, revision, timeline, at },
                      { onlineOnly: true },
                    );
                    reload();
                  });
                }}
              >
                Delete server version
              </button>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
