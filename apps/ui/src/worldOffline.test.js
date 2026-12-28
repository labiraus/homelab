import "fake-indexeddb/auto";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { openDB } from "idb";
import {
  bindDeviceAccount,
  enableOffline,
  downloadWorld,
  clearDevice,
  worldRequest,
  candidateKey,
  candidateLibrary,
  setPrivateSync,
  keepCandidate,
  writeRecovery,
  discardRecovery,
  exportCandidate,
  importCandidate,
  cacheRead,
  deviceQueue,
  lockDevice,
  offlineIdentity,
  saveLocalDraft,
  loadLocalDraft,
  syncDevice,
  exportDevice,
  importDevice,
  registerLocalWriter,
  flushLocalWriting,
} from "./worldOffline.js";
const offline = async () => {
  throw Object.assign(Error("Disconnected"), { networkFailure: true });
};
const body = () => ({
  id: crypto.randomUUID(),
  baseRevision: 4,
  reason: "Observed collapse",
  operations: [
    {
      action: "put",
      id: "x",
      record: { id: "x", kind: "source", label: "Notes" },
    },
  ],
});
beforeEach(async () => {
  await bindDeviceAccount("author@example.test");
  await clearDevice();
  await bindDeviceAccount("author@example.test");
  await enableOffline();
});
afterEach(() => vi.unstubAllGlobals());
describe("Durable account-separated authoring", () => {
  it("keeps private sync permission on one device and never queues sync requests", async () => {
    const account = "author@example.test";
    const name = candidateKey("/w", "thread", "result", {
      revision: 4,
      timeline: "main",
    });
    const read = async () => (await candidateLibrary("/w")).get(name);
    await setPrivateSync(account, name, true);
    expect((await read()).syncEnabled).toBe(true);
    await expect(
      worldRequest("/w/versions", { action: "list" }, { onlineOnly: true }, offline),
    ).rejects.toThrow("Disconnected");
    expect(await deviceQueue()).toEqual([]);
    const backup = await exportDevice();
    await bindDeviceAccount("other@example.test");
    await enableOffline();
    expect(await read()).toBeUndefined();
    await expect(setPrivateSync(account, name, false)).rejects.toThrow(/Account/);
    await bindDeviceAccount(account);
    await enableOffline();
    expect((await read()).syncEnabled).toBe(true);
    await clearDevice();
    await bindDeviceAccount(account);
    await enableOffline();
    await importDevice(backup);
    expect(await read()).toBeUndefined();
    lockDevice();
    await expect(setPrivateSync(account, name, true)).rejects.toThrow(/Account/);
  });

  it("keeps incomplete record fields in full recovery backups only and rejects a different record", async () => {
    const account = "author@example.test";
    const name = candidateKey("/w", "thread", "reply", { revision: 4, timeline: "main" });
    const id = crypto.randomUUID();
    const edits = body();
    const detail = {
      index: 0, draft: { ...edits.operations[0].record, from: "-" },
      fields: [], relations: [], attributes: [{ name: "", value: "unfinished" }],
    };
    await writeRecovery(account, name, id, { ...edits, detail });
    const text = await exportDevice();
    await clearDevice();
    await bindDeviceAccount(account);
    await enableOffline();
    const invalid = JSON.parse(text);
    invalid.drafts[0][1].detail.draft.id = "wrong";
    await expect(importDevice(JSON.stringify(invalid))).rejects.toThrow(/fields/);
    await importDevice(text);
    const library = (await candidateLibrary("/w")).get(name);
    expect(library.recoveries[0].detail).toEqual(detail);
    expect(library.versions).toEqual([]);
    expect(await deviceQueue()).toEqual([]);
    await expect(exportCandidate(name, id)).rejects.toThrow(/available/);
  });

  it("isolates recovery slots from kept versions, queues, other tabs and accounts", async () => {
    const account = "author@example.test";
    const scope = { revision: 4, timeline: "main", at: "-9223372036854775808" };
    const name = candidateKey("/w", "thread", "reply", scope);
    const first = crypto.randomUUID(),
      second = crypto.randomUUID();
    const edits = body();
    edits.operations[0].record.from = "9223372036854775807";
    const read = async () => (await candidateLibrary("/w")).get(name);
    await writeRecovery(account, name, first, edits);
    const [stale] = (await read()).recoveries;
    await writeRecovery(account, name, first, { ...edits, reason: "Newer" });
    await writeRecovery(account, name, second, edits);
    await expect(discardRecovery(account, stale)).rejects.toThrow(/changed/);
    expect((await read()).recoveries).toHaveLength(2);
    expect((await read()).versions).toEqual([]);
    expect(await deviceQueue()).toEqual([]);
    await expect(exportCandidate(name, first)).rejects.toThrow(/available/);
    const backup = await exportDevice();
    await clearDevice();
    await bindDeviceAccount(account);
    await enableOffline();
    expect(await read()).toBeUndefined();
    await importDevice(backup);
    await writeRecovery(account, name, first, null);
    const [copy] = (await read()).recoveries;
    expect(copy).toMatchObject({ id: second, operations: edits.operations });
    await bindDeviceAccount("other@example.test");
    await enableOffline();
    expect(await read()).toBeUndefined();
    await expect(writeRecovery(account, name, first, edits)).rejects.toThrow(
      /Account/,
    );
    await expect(discardRecovery(account, copy)).rejects.toThrow(/Account/);
    await bindDeviceAccount(account);
    await enableOffline();
    await discardRecovery(account, copy);
    expect(await read()).toBeUndefined();
  });
  it("keeps independent candidate versions and proposal links under the original account and pin", async () => {
    const key = candidateKey("/w", "thread", "reply", {
      revision: 4,
      timeline: "main",
      at: 0,
    });
    const request = body();
    await Promise.all(
      ["First", "Second"].map((reason) =>
        keepCandidate(key, request.operations, reason),
      ),
    );
    await worldRequest("/w/changes", request, { candidateKey: key }, offline);
    const book = await candidateLibrary("/w");
    expect(
      book
        .get(key)
        .versions.map((v) => v.reason)
        .sort(),
    ).toEqual(["First", "Second"]);
    expect(book.get(key).proposals[0]).toMatchObject({
      id: request.id,
      status: "queued",
      body: request,
    });
    expect(
      book.has(
        candidateKey("/w", "thread", "reply", {
          revision: 4,
          timeline: "main",
        }),
      ),
    ).toBe(false);
    expect(
      book.has(
        candidateKey("/w", "thread", "reply", {
          revision: 5,
          timeline: "main",
          at: 0,
        }),
      ),
    ).toBe(false);
    expect((await candidateLibrary("/other")).size).toBe(0);
    const exported = await exportDevice();
    await clearDevice();
    await bindDeviceAccount("author@example.test");
    await enableOffline();
    await importDevice(exported);
    expect((await candidateLibrary("/w")).get(key).versions).toHaveLength(2);
    await bindDeviceAccount("other@example.test");
    await enableOffline();
    expect((await candidateLibrary("/w")).size).toBe(0);
    lockDevice();
    await expect(
      keepCandidate(key, request.operations, "Blocked"),
    ).rejects.toThrow(/not enabled/);
  });
  it("transfers only one kept version and merges concurrent imports without replaying work", async () => {
    const scope = { revision: 4, timeline: "main", at: 0 };
    const name = candidateKey("/w", "thread", "reply", scope);
    const request = body();
    request.operations[0].record.from = "-9223372036854775808";
    request.operations[0].record.until = "9223372036854775807";
    await keepCandidate(name, request.operations, "Take this");
    const [version] = (await candidateLibrary("/w")).get(name).versions;
    await keepCandidate(name, request.operations, "Leave this");
    await saveLocalDraft("story", { narration: "Private story" });
    await worldRequest("/w/changes", request, { candidateKey: name }, offline);
    const text = await exportCandidate(name, version.id);
    expect(JSON.parse(text)).toEqual({
      format: "worldbuilder-candidate-v1",
      account: "author@example.test",
      draft: version,
    });
    await clearDevice();
    await bindDeviceAccount("author@example.test");
    await enableOffline();
    const results = await Promise.all([
      importCandidate(name, text),
      importCandidate(name, text),
    ]);
    expect(results.sort()).toEqual([false, true]);
    expect((await candidateLibrary("/w")).get(name)).toEqual({
      versions: [version],
      recoveries: [],
      proposals: [],
    });
    expect(await deviceQueue()).toEqual([]);
    expect(await loadLocalDraft("story")).toBeUndefined();
    for (const other of [
      candidateKey("/other", "thread", "reply", scope),
      candidateKey("/w", "other", "reply", scope),
      candidateKey("/w", "thread", "other", scope),
      candidateKey("/w", "thread", "reply", { ...scope, timeline: "fork" }),
      candidateKey("/w", "thread", "reply", { ...scope, revision: 5 }),
      candidateKey("/w", "thread", "reply", { ...scope, at: undefined }),
    ])
      await expect(importCandidate(other, text)).rejects.toThrow(
        /original scope/,
      );
    await bindDeviceAccount("other@example.test");
    await enableOffline();
    await expect(importCandidate(name, text)).rejects.toThrow(/account/);
    await expect(exportCandidate(name, version.id)).rejects.toThrow(
      /available/,
    );
    expect((await candidateLibrary("/w")).size).toBe(0);
    lockDevice();
    await expect(importCandidate(name, text)).rejects.toThrow(
      /offline writing/,
    );
  });

  it("refuses malformed versions and protects kept edits in both import formats", async () => {
    const name = candidateKey("/w", "thread", "reply", {
      revision: 4,
      timeline: "main",
    });
    await keepCandidate(name, body().operations, "My copy");
    const [version] = (await candidateLibrary("/w")).get(name).versions;
    const file = JSON.parse(await exportCandidate(name, version.id));
    for (const bad of [
      { ...file, queue: [body()] },
      { ...file, draft: { ...version, id: "../other" } },
      { ...file, draft: { ...version, operations: [] } },
      {
        ...file,
        draft: {
          ...version,
          operations: [{ action: "delete", id: "x", record: {} }],
        },
      },
    ])
      await expect(
        importCandidate(name, JSON.stringify(bad)),
      ).rejects.toThrow();
    file.draft.operations[0].record.attributes = { description: {} };
    await expect(importCandidate(name, JSON.stringify(file))).rejects.toThrow(
      /Invalid/,
    );
    file.draft.operations[0].record = {
      ...version.operations[0].record,
      from: "9223372036854775808",
    };
    await expect(importCandidate(name, JSON.stringify(file))).rejects.toThrow(
      /64-bit/,
    );
    file.draft = { ...version, reason: "Overwritten" };
    await expect(importCandidate(name, JSON.stringify(file))).rejects.toThrow(
      /different edits/,
    );
    const backup = JSON.parse(await exportDevice());
    backup.drafts[0][1].reason = "Overwrite from full backup";
    backup.drafts.unshift(["author@example.test\nessay", { text: "Rollback" }]);
    await expect(importDevice(JSON.stringify(backup))).rejects.toThrow(
      /different edits/,
    );
    expect(await loadLocalDraft("essay")).toBeUndefined();
    expect((await candidateLibrary("/w")).get(name).versions).toEqual([
      version,
    ]);
  });

  it("derives a focused page only from the downloaded revision and exact tick", async () => {
    const edge = {
      kind: "relationship",
      subject: "a",
      target: "b",
      source: "s",
      predicate: "helps",
    };
    const records = [
      { id: "a", kind: "entity", label: "A", type: "faction" },
      { id: "faction", kind: "type", label: "Faction" },
      { id: "b", kind: "entity", label: "B" },
      { id: "s", kind: "source", label: "Book" },
      { ...edge, id: "gone", until: "9223372036854775806" },
      { ...edge, id: "second" },
      { ...edge, id: "first", from: "9223372036854775806" },
    ];
    await downloadWorld("w", "main", async (path) => {
      if (path === "/w") return { id: "w", revision: 4 };
      if (path.startsWith("/w/canon?"))
        return { records, total: records.length };
      return [];
    });
    const path =
      "/w/records/b/connections?kind=relationship&timeline=main&revision=4&at=9223372036854775806&limit=1";
    const page = await worldRequest(path, undefined, {}, offline);
    expect(page).toMatchObject({
      total: 2,
      records: [{ id: "first" }],
      labels: { a: "A", b: "B", s: "Book" },
      offline: true,
      predicates: ["helps"],
      neighborTypes: { faction: "Faction" },
    });
    for (const filter of [
      "direction=outgoing",
      "predicate=other",
      "neighborType=place",
    ]) {
      const empty = await worldRequest(
        path + "&" + filter,
        undefined,
        {},
        offline,
      );
      expect(empty).toMatchObject({
        total: 0,
        records: [],
        predicates: ["helps"],
      });
    }
    await expect(
      worldRequest(
        path.replace("revision=4", "revision=3"),
        undefined,
        {},
        offline,
      ),
    ).rejects.toThrow(/not been downloaded/);
  });
  it("preserves explicit saves and exact retries without automatically queuing AI", async () => {
    const request = body();
    await worldRequest("/w/changes", request, {}, offline);
    await worldRequest("/w/changes", request, {}, offline);
    expect(await deviceQueue()).toHaveLength(1);
    await expect(
      worldRequest(
        "/w/changes",
        { ...request, reason: "Changed" },
        {},
        offline,
      ),
    ).rejects.toThrow("immutable");
    await expect(
      worldRequest("/w/reason", { question: "Generate" }, {}, offline),
    ).rejects.toThrow("connection");
    expect((await deviceQueue())[0].body).toEqual(request);
  });
  it("commits the story queue, provisional version and receipt together and rejects stale writes", async () => {
    await cacheRead("/w/sessions/s", { id: "s", version: 0, state: {} });
    const turn = {
      requestId: crypto.randomUUID(),
      expectedVersion: 0,
      narration: "Walk",
      operations: [],
    };
    await worldRequest("/w/sessions/s/turns", turn, {}, offline);
    await worldRequest("/w/sessions/s/turns", turn, {}, offline);
    expect(
      await worldRequest("/w/sessions/s", undefined, {}, offline),
    ).toMatchObject({ version: 1 });
    expect(
      await worldRequest("/w/sessions/s/turns", undefined, {}, offline),
    ).toHaveLength(1);
    await expect(
      worldRequest(
        "/w/sessions/s/turns",
        { ...turn, requestId: crypto.randomUUID() },
        {},
        offline,
      ),
    ).rejects.toThrow("version");
    expect(await deviceQueue()).toHaveLength(1);
  });
  it("hides retained work after sign-out and from a different account", async () => {
    await saveLocalDraft("essay", { text: "Private" });
    lockDevice();
    expect(offlineIdentity()).toBeNull();
    expect(await loadLocalDraft("essay")).toBeNull();
    await bindDeviceAccount("reader@example.test");
    await enableOffline();
    expect(await loadLocalDraft("essay")).toBeUndefined();
    await bindDeviceAccount("author@example.test");
    await enableOffline();
    expect(await loadLocalDraft("essay")).toEqual({ text: "Private" });
  });
  it("does not substitute cached content for authorization refusals", async () => {
    await cacheRead("/w", { secret: "Stored" });
    const denied = async () => {
      throw Object.assign(Error("Sign in"), { status: 401 });
    };
    await expect(worldRequest("/w", undefined, {}, denied)).rejects.toThrow(
      "Sign in",
    );
  });
  it("retries a lost acknowledgement unchanged and serializes concurrent synchronizers", async () => {
    const request = body();
    await worldRequest("/w/changes", request, {}, offline);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ valid: true, email: "author@example.test" }),
      })),
    );
    const delivered = [];
    let lost = true;
    const online = async (path, payload) => {
      if (!payload) return { capabilities: { offlineDrafts: true } };
      delivered.push(structuredClone(payload));
      if (lost) {
        lost = false;
        throw Error("Lost acknowledgement");
      }
      return { id: payload.id };
    };
    await syncDevice(online);
    expect((await deviceQueue())[0].status).toBe("queued");
    await Promise.all([syncDevice(online), syncDevice(online)]);
    expect(delivered).toEqual([request, request]);
    expect((await deviceQueue())[0].status).toBe("synced");
  });
  it("pauses divergent story turns and dependencies without changing versions", async () => {
    await cacheRead("/w/sessions/s", { id: "s", version: 0, state: {} });
    const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
    for (let version = 0; version < 2; version++)
      await worldRequest(
        "/w/sessions/s/turns",
        {
          requestId: crypto.randomUUID(),
          expectedVersion: version,
          narration: "Walk",
          operations: [],
        },
        {},
        offline,
      );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ valid: true, email: "author@example.test" }),
      })),
    );
    clock.mockRestore();
    const sent = [];
    await syncDevice(async (path, payload) => {
      if (!payload) return { capabilities: { offlineDrafts: true } };
      sent.push(payload);
      throw Object.assign(Error("Version changed"), { status: 409 });
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].expectedVersion).toBe(0);
    expect((await deviceQueue()).map((q) => q.status)).toEqual([
      "conflict",
      "queued",
    ]);
  });
  it("roundtrips work and rolls back a corrupt import atomically", async () => {
    const request = body();
    await worldRequest("/w/changes", request, {}, offline);
    await saveLocalDraft("essay", { text: "Keep" });
    const backup = await exportDevice();
    await clearDevice();
    await bindDeviceAccount("author@example.test");
    await enableOffline();
    await importDevice(backup);
    expect((await deviceQueue())[0].body).toEqual(request);
    const bad = JSON.parse(backup);
    bad.queue = [
      { ...bad.queue[0], id: "fresh", body: { ...request, id: "fresh" } },
      { ...bad.queue[0], account: "other@example.test" },
    ];
    await expect(importDevice(JSON.stringify(bad))).rejects.toThrow();
    expect(await deviceQueue()).toHaveLength(1);
  });
  it("awaits local writing before update and propagates quota failure", async () => {
    const stop = registerLocalWriter(async () => {
      throw new DOMException("Storage full", "QuotaExceededError");
    });
    await expect(flushLocalWriting()).rejects.toThrow("Storage full");
    stop();
    const put = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(() => {
        throw new DOMException("Storage full", "QuotaExceededError");
      });
    await expect(saveLocalDraft("quota", { text: "Keep" })).rejects.toThrow(
      "Storage full",
    );
    await expect(
      writeRecovery("author@example.test", "quota", crypto.randomUUID(), body()),
    ).rejects.toThrow("Storage full");
    await expect(
      worldRequest("/w/changes", body(), {}, offline),
    ).rejects.toThrow("Storage full");
    put.mockRestore();
    expect(await deviceQueue()).toHaveLength(0);
  });
});
