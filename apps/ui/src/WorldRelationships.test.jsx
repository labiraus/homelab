import { expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import WorldResponse from "./WorldResponse.jsx";
import WorldRelationships from "./WorldRelationships.jsx";
import { relationshipFilterHint } from "./worldWorkspace.js";

const scope = {
  worldId: "w",
  revision: 2,
  timeline: "fork",
  at: "9223372036854775807",
};
const council = { id: "council", kind: "entity", label: "Council of Ashfall" };
const house = { id: "house", kind: "entity", label: "Northern House" };
const edge = {
  id: "influence",
  kind: "relationship",
  subject: "house",
  target: "council",
  predicate: "influences",
  source: "book",
};
const labels = {
  council: council.label,
  house: house.label,
  book: "Court minutes",
};
const page = {
  recordId: "council",
  revision: 2,
  timeline: "fork",
  records: [edge],
  total: 1,
  labels,
};

function answer(
  api,
  citations,
  question = "Show me which factions influence the Council of Ashfall.",
) {
  const onInspect = vi.fn(),
    onExplore = vi.fn();
  render(
    <WorldResponse
      message={{
        id: "stable-result",
        intent: "ask",
        question,
        scope,
        result: {
          workflow: "canon_query",
          baseRevision: 2,
          answer: "An interpretation.",
          citations,
          operations: [],
        },
      }}
      api={api}
      path="/w"
      onInspect={onInspect}
      onExplore={onExplore}
    />,
  );
  return { onInspect, onExplore };
}

it("resolves an edge-only citation, inspects each record and returns to the selected page", async () => {
  const api = vi.fn(async (path) => {
    const url = new URL(path, "https://fixture.invalid");
    const id = url.pathname.split("/").at(-1);
    if (id !== "connections")
      return { record: { influence: edge, council, house }[id] };
    if (path.includes("/house/")) return { ...page, recordId: "house" };
    if (url.searchParams.get("offset") === "4") return { ...page, total: 5 };
    return {
      ...page,
      records: [0, 1, 2, 3].map((i) => ({ ...edge, id: "first-" + i })),
      total: 5,
    };
  });
  const { onInspect, onExplore } = answer(api, [
    "w:2:fork:influence",
    "other:2:fork:council",
  ]);
  fireEvent.click(await screen.findByText("More relationships"));
  await screen.findByText(/5–5 of 5/);
  fireEvent.click(
    screen.getByLabelText(
      "Inspect influences from Northern House to Council of Ashfall",
    ),
  );
  fireEvent.click(screen.getByText("Source · Court minutes"));
  expect(onInspect.mock.calls).toEqual([
    [{ ...scope, id: "influence" }],
    [{ ...scope, id: "book" }],
  ]);
  fireEvent.click(screen.getByLabelText("Focus on Northern House"));
  fireEvent.click(await screen.findByText("Inspect Northern House"));
  expect(onInspect).toHaveBeenLastCalledWith({ ...scope, id: "house" });
  fireEvent.click(screen.getByText("Open in Explore"));
  expect(onExplore).toHaveBeenCalledWith({ ...scope, id: "house" });
  fireEvent.click(screen.getByText(/Previous focus/));
  await screen.findByText(/5–5 of 5/);
  for (const [path, body] of api.mock.calls) {
    expect(body).toBeUndefined();
    expect(path).toMatch(/^\/w\/records\//);
    expect(
      Object.fromEntries(new URL(path, "https://fixture.invalid").searchParams),
    ).toMatchObject({ timeline: "fork", revision: "2", at: scope.at });
  }
});

it.each([
  [
    "Show me which factions influence the Council of Ashfall.",
    "incoming",
    "influences",
  ],
  [
    "Which factions does the Council of Ashfall influence?",
    "outgoing",
    "influences",
  ],
  [
    "Which factions is the Council of Ashfall influenced by?",
    "incoming",
    "influences",
  ],
  [
    "What factions are influenced by the Council of Ashfall?",
    "outgoing",
    "influences",
  ],
  ["Which factions advise the Council of Ashfall?", "incoming", "advises"],
  [
    "Which factions does the Council of Ashfall support?",
    "outgoing",
    "supports",
  ],
  [
    "Which factions are opposed by the Council of Ashfall?",
    "outgoing",
    "opposes",
  ],
  ["What factions is the Council of Ashfall backed by?", "incoming", "backs"],
])(
  "suggests a reversible, pinned filter for %s",
  async (question, direction, predicate) => {
    const api = vi.fn(async (path) =>
      path.includes("/connections?")
        ? {
            ...page,
            predicates: [
              "influences",
              "backs",
              "supports",
              "opposes",
              "advises",
            ],
            neighborTypes: { group: "Faction", region: "Region" },
            ...(path.includes("direction=") ? { total: 0, records: [] } : {}),
          }
        : { record: council },
    );
    answer(api, ["w:2:fork:council"], question);
    const label = `Filter to ${direction} ${predicate} · Faction`;
    const suggestion = await screen.findByText(label);
    expect(screen.getByText("1 direct relationship")).toBeVisible();
    expect(api).toHaveBeenCalledTimes(2);
    fireEvent.click(suggestion);
    await screen.findByText("No relationships match these filters.");
    const [path, body] = api.mock.calls.at(-1);
    expect(body).toBeUndefined();
    expect(
      Object.fromEntries(new URL(path, "https://fixture.invalid").searchParams),
    ).toMatchObject({
      revision: "2",
      timeline: "fork",
      at: scope.at,
      offset: "0",
      direction,
      predicate,
      neighborType: "group",
    });
    expect(screen.queryByText(label)).toBeNull();
    expect(screen.getByLabelText("Direction")).toHaveValue(direction);
    fireEvent.click(screen.getByText("Clear filters"));
    await screen.findByText(label);
    expect(screen.getByText("1 direct relationship")).toBeVisible();
  },
);

it.each([
  "Which factions support or oppose the Council of Ashfall?",
  "Which factions do not influence the Council of Ashfall?",
  "Who is allied with the Council of Ashfall?",
  "What does the Council of Ashfall think about its advisors?",
  "Which factions visit the Council of Ashfall?",
])("does not propose a direction for %s", (question) => {
  const hint = relationshipFilterHint(question);
  expect(hint).toBeUndefined();
});

it.each([
  [{ group: "Faction", rival: "Faction" }, ["influences"]],
  [{ group: "Faction" }, ["influences", "influence"]],
  [{ group: "Family" }, ["influences"]],
  [{ group: "Faction" }, ["backs"]],
])(
  "leaves ambiguous or unavailable choices manual (%j, %j)",
  async (neighborTypes, predicates) => {
    const api = vi.fn(async (path) =>
      path.includes("/connections?")
        ? { ...page, predicates, neighborTypes }
        : { record: council },
    );
    answer(api, ["w:2:fork:council"]);
    await screen.findByText("Filter relationships");
    expect(screen.queryByText(/^Filter to /)).toBeNull();
    expect(api).toHaveBeenCalledTimes(2);
  },
);

it("offers distinct choices for duplicate labels and never treats draft text as an entity ID", async () => {
  const api = vi.fn(async (path) =>
    path.includes("/connections?")
      ? { ...page, records: [], total: 0 }
      : {
          record: path.includes("/twin?")
            ? { ...council, id: "twin" }
            : council,
        },
  );
  answer(api, ["w:2:fork:council", "w:2:fork:twin"]);
  const pick = await screen.findByText("Council of Ashfall (council)");
  expect(api).toHaveBeenCalledTimes(2);
  fireEvent.click(pick);
  await screen.findByText(/No published relationships/);
  fireEvent.click(screen.getByText("Close relationships"));
  expect(
    screen.queryByRole("region", { name: "Focused relationships" }),
  ).toBeNull();
  fireEvent.click(screen.getByText("Reopen relationships"));
  await screen.findByText("Council of Ashfall (twin)");
});

it("keeps ordinary answers compact and supports explicit focus from their preview", async () => {
  const api = vi.fn(async (path) =>
    path.includes("/connections?") ? page : { record: council },
  );
  answer(api, ["w:2:fork:council"], "Who chairs the council?");
  const open = await screen.findByText("Show relationships");
  expect(api).toHaveBeenCalledTimes(1);
  fireEvent.click(open);
  expect(
    await screen.findByText("Relationships of Council of Ashfall"),
  ).toHaveFocus();
  fireEvent.click(screen.getByText("Close relationships"));
  expect(open).toHaveFocus();
});

it("searches at tick zero, fails closed on the wrong pin and retries without changing scope", async () => {
  const api = vi
    .fn()
    .mockResolvedValueOnce({ records: [council], total: 1 })
    .mockResolvedValueOnce({ ...page, revision: 3 })
    .mockRejectedValueOnce(Error("Unavailable"))
    .mockResolvedValueOnce(page);
  render(
    <WorldRelationships api={api} path="/w" scope={{ ...scope, at: 0 }} />,
  );
  fireEvent.change(screen.getByLabelText("Find a relationship subject"), {
    target: { value: "Ashfall" },
  });
  fireEvent.click(screen.getByText("Find entity"));
  fireEvent.click(await screen.findByText("Council of Ashfall (council)"));
  fireEvent.click(await screen.findByText("Retry relationships"));
  await waitFor(() =>
    expect(screen.getByRole("alert")).toHaveTextContent("Unavailable"),
  );
  expect(screen.queryByText("Northern House")).toBeNull();
  fireEvent.click(screen.getByText("Retry relationships"));
  await screen.findByText("Relationships of Council of Ashfall");
  expect(api.mock.calls[0][0]).toContain("kind=entity");
  for (const [path] of api.mock.calls) expect(path).toContain("at=0");
});
