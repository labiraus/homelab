import { test, expect } from "@playwright/test";

// Isolated UI contract fixtures only. Real authorisation/publication is exercised
// separately by worldbuilder.spec.js against the owned PostgreSQL Go server.
async function fixture(page, options = {}) {
  const world = {
    id: "fixture-world",
    name: "The Shattered Empire",
    revision: 7,
    defaultTimeline: "main",
    role: "editor",
    ...options.world,
    capabilities: {
      conversationText: true,
      reasonReferences: true,
      ...options.world?.capabilities,
    },
  };
  const worlds = options.worlds || [
    world,
    { ...world, id: "other-world", name: "Another world" },
  ];
  const records = [
    {
      id: "person",
      kind: "type",
      label: "Person",
      fields: { alive: "boolean" },
    },
    { id: "main", kind: "timeline", label: "Primary timeline" },
    { id: "source", kind: "source", label: "The chronicle" },
    {
      id: "aldric",
      kind: "entity",
      type: "person",
      label: "King Aldric",
      attributes: { description: "The last ruler of the northern houses." },
    },
    {
      id: "battle",
      kind: "event",
      label: "Battle of Ashfall",
      timeline: "main",
      source: "source",
      from: 842,
    },
  ];
  records.push(...(options.records || []));
  const calls = [],
    changes = options.changes || [],
    sessions = options.sessions || [],
    definitions = [],
    turns = options.turns || [];
  const conversations = options.shared?.conversations ?? [],
    messages = options.shared?.messages ?? [];
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(test.info().project.use.baseURL).origin)
      return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    let body = route.request().postDataJSON();
    calls.push({
      path: url.pathname,
      body,
      query: Object.fromEntries(url.searchParams),
    });
    let data = [];
    if (url.pathname === "/api/auth/status")
      data = { valid: true, email: "editor@example.test", mode: "fixture" };
    else if (url.pathname === "/api/auth/providers") data = { providers: [] };
    else if (url.pathname === "/api/worlds") {
      if (body) {
        data = { ...world, ...body, revision: 0, role: "owner" };
        worlds.push(data);
      } else data = worlds;
    } else if (url.pathname === "/api/worlds/fixture-world") data = world;
    else if (url.pathname.endsWith("/generations"))
      data = { enabled: false, items: [] };
    else if (
      url.pathname.endsWith("/canon") ||
      url.pathname.endsWith("/search")
    )
      data = {
        world,
        revision: Number(url.searchParams.get("revision") || 7),
        timeline: url.searchParams.get("timeline") || "main",
        records: records.filter(
          (r) =>
            (!url.searchParams.get("kind") ||
              url.searchParams.get("kind").split(",").includes(r.kind)) &&
            (!url.searchParams.get("q") ||
              (r.label || "")
                .toLowerCase()
                .includes(url.searchParams.get("q").toLowerCase())),
        ),
        total: records.filter(
          (r) =>
            !url.searchParams.get("kind") ||
            url.searchParams.get("kind").split(",").includes(r.kind),
        ).length,
      };
    else if (url.pathname.endsWith("/reconciliation"))
      data = options.comparison || {
        baseRevision: 7,
        currentRevision: 7,
        records: [],
      };
    else if (
      url.pathname.endsWith("/connections") &&
      url.searchParams.get("kind") === "relationship"
    ) {
      const recordId = url.pathname.split("/").at(-2);
      const all = records.filter(
        (r) =>
          r.kind === "relationship" &&
          (r.subject === recordId || r.target === recordId),
      );
      const other = (edge) =>
        records.find(
          (r) =>
            r.id === (edge.subject === recordId ? edge.target : edge.subject),
        );
      const { direction, predicate, neighborType } = Object.fromEntries(
        url.searchParams,
      );
      const edges = all.filter(
        (edge) =>
          (!direction ||
            (direction === "incoming"
              ? edge.target === recordId
              : edge.subject === recordId)) &&
          (!predicate || predicate === edge.predicate) &&
          (!neighborType || other(edge)?.type === neighborType),
      );
      data = {
        recordId,
        predicates: [...new Set(all.map((r) => r.predicate))],
        neighborTypes: Object.fromEntries(
          records.filter((r) => r.kind === "type").map((r) => [r.id, r.label]),
        ),
        records: edges,
        total: edges.length,
        revision: Number(url.searchParams.get("revision")),
        timeline: url.searchParams.get("timeline"),
        labels: Object.fromEntries(records.map((r) => [r.id, r.label])),
      };
    } else if (url.pathname.includes("/records/"))
      data = {
        record: records.find((r) => r.id === url.pathname.split("/").at(-1)),
        revision: Number(url.searchParams.get("revision")),
        timeline: url.searchParams.get("timeline"),
      };
    else if (url.pathname.endsWith("/conversations")) {
      if (body) conversations.push(body);
      data = body || conversations;
    } else if (url.pathname.endsWith("/messages")) {
      const conversation = url.pathname.split("/").at(-2);
      if (body && options.failMessage === body.request.text) {
        options.failMessage = null;
        return route.fulfill({
          status: 503,
          json: { error: "Message not saved" },
        });
      }
      if (body && !messages.some((m) => m.id === body.id))
        messages.push({
          ...body,
          conversation,
          actor: "editor@example.test",
          status: "saved",
        });
      data = body || messages.filter((m) => m.conversation === conversation);
    } else if (
      url.pathname.endsWith("/reason") ||
      url.pathname.endsWith("/generate")
    ) {
      const saved = url.pathname.endsWith("/generate")
        ? messages.find((m) => m.id === url.pathname.split("/").at(-2))
        : null;
      if (saved) body = saved.request;
      if (body.question.endsWith("fail please"))
        return route.fulfill({
          status: 503,
          json: { error: "AI is temporarily unavailable" },
        });
      data = {
        baseRevision: body.revision,
        answer:
          options.answer ||
          (body.workflow === "story_turn"
            ? "The gates of Ashfall open before you."
            : body.workflow === "canon_proposal"
              ? "A new possibility for the northern houses."
              : "Aldric ruled the northern houses."),
        unknown: false,
        citations: (options.citedIds || ["aldric"]).map(
          (id) => `fixture-world:${body.revision}:main:${id}`,
        ),
        operations:
          body.workflow === "canon_proposal"
            ? [
                {
                  action: "put",
                  id: "rival",
                  record: {
                    id: "rival",
                    kind: "entity",
                    type: "person",
                    label: "Rival",
                    attributes: {
                      description:
                        "A diplomat divided between duty and loyalty.",
                      motivation: "Protect her house",
                    },
                  },
                },
              ]
            : [],
        sessionVersion: body.expectedVersion,
        choices:
          body.workflow === "story_turn"
            ? [
                {
                  id: "enter",
                  label: "Enter the city",
                  direction: "Enter the city",
                },
              ]
            : [],
      };
      if (body.workflow === "canon_proposal" && options.operations)
        data.operations = options.operations;
      if (saved) {
        saved.result = data;
        saved.status = "complete";
        return route.fulfill({
          contentType: "text/event-stream",
          body: `event: result\ndata: ${JSON.stringify(data)}\n\n`,
        });
      }
    } else if (url.pathname.endsWith("/changes/preview")) {
      data = {
        baseRevision: body.baseRevision,
        currentRevision: world.revision,
        timeline: body.timeline,
        at: body.at,
        outsideScope: [],
        records: body.operations.map((op) => ({
          id: op.id,
          before: records.find((r) => r.id === op.id) || null,
          after: op.record || null,
        })),
        related: records.filter((r) => r.kind === "event"),
        total: 1,
      };
    } else if (url.pathname.endsWith("/diff")) {
      const change = changes.find(
        (c) => c.id === url.pathname.split("/").at(-2),
      );
      if (change)
        data = {
          baseRevision: change.baseRevision,
          records: change.operations.map((op) => ({
            id: op.id,
            before: records.find((r) => r.id === op.id) || null,
            after: op.record || null,
          })),
        };
    } else if (url.pathname.endsWith("/changes")) {
      if (body) {
        data = changes.find((change) => change.id === body.id);
        if (!data) {
          data = { ...body, author: "editor@example.test", status: "draft" };
          changes.push(data);
          if (options.loseFirstChange) {
            options.loseFirstChange = false;
            return route.abort("failed");
          }
        }
      } else data = changes;
    } else if (url.pathname.endsWith("/submit")) {
      const c = changes.find((c) => c.id === url.pathname.split("/").at(-2));
      c.status = "ready_for_review";
      data = c;
    } else if (url.pathname.endsWith("/story-definitions")) {
      if (body) {
        definitions.push(body);
        data = body;
      } else data = definitions;
    } else if (url.pathname.endsWith("/sessions")) {
      if (body) {
        sessions.push({
          ...body,
          definition: definitions.find((d) => d.id === body.definitionId),
          version: 0,
          state: {},
          memory: {},
        });
        data = sessions.at(-1);
      } else data = sessions;
    } else if (url.pathname.endsWith("/turns")) {
      if (body) {
        turns.push({
          version: ++sessions[0].version,
          narration: body.narration,
        });
        data = turns.at(-1);
        sessions[0].memory.choices = body.choices;
      } else data = turns;
    } else if (url.pathname.includes("/sessions/"))
      data = sessions.find((s) => s.id === url.pathname.split("/").at(-1));
    await route.fulfill({ json: data });
  });
  await page.goto(
    options.library ? "/#/worlds" : "/#/worlds/fixture-world/workspace",
  );
  await expect(
    page.getByRole("heading", {
      name: options.library ? "Your worlds" : "What happens next?",
      exact: true,
    }),
  ).toBeVisible();
  return { calls, changes, sessions, world };
}
async function nav(page, name) {
  const link = page.getByRole("link", { name, exact: true });
  await page.locator("#world-navigation").waitFor({ state: "attached" });
  if (!(await link.isVisible()))
    await page
      .getByRole("button", { name: "World navigation", exact: true })
      .click();
  await link.click();
}
async function send(page, text) {
  await page.getByLabel("Question or creative direction").fill(text);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
}

for (const width of [320, 390, 768, 1024, 1440])
  for (const theme of ["light", "dark"]) {
    test(`focused relationships ${theme} ${width}px keep selection and the saved answer pin`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const state = await fixture(page, {
        world: { role: "author", capabilities: { conversations: true } },
        records: [
          { id: "veyr", kind: "entity", label: "House Veyr", type: "person" },
          {
            id: "advises",
            kind: "relationship",
            subject: "veyr",
            target: "aldric",
            predicate: "influences",
            source: "source",
          },
        ],
      });
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      const historical = theme === "dark";
      if (historical) {
        await nav(page, "Explore");
        await page
          .getByText("Timeline and history filters", { exact: true })
          .click();
        await page.getByLabel("Historical revision", { exact: true }).fill("3");
        await page.getByLabel("Fictional time", { exact: true }).fill("0");
        await page
          .getByRole("button", { name: "Load canon", exact: true })
          .click();
        await expect(
          page.getByText(/Showing .*of .*records at revision 3/),
        ).toBeVisible();
        await page
          .getByRole("button", { name: "Back to conversation" })
          .click();
      }
      await send(page, "Show me who influences King Aldric.");
      const graph = page.getByRole("region", { name: "Focused relationships" });
      const neighbor = graph.getByRole("button", {
        name: "Focus on House Veyr",
      });
      await expect(neighbor).toBeVisible();
      await graph.getByText("Filter relationships", { exact: true }).click();
      await graph
        .getByRole("combobox", { name: "Direction", exact: true })
        .selectOption("incoming");
      await graph
        .getByRole("combobox", { name: "Relationship", exact: true })
        .selectOption("influences");
      await graph
        .getByRole("combobox", { name: "Other entity type", exact: true })
        .selectOption("person");
      await graph.getByRole("button", { name: "Apply filters" }).click();
      await expect(graph).toContainText("Filter relationships · filtered");
      await expect(neighbor).toBeVisible();
      const origin = page.url();
      const source = graph.getByRole("button", {
        name: "Source · The chronicle",
      });
      await source.click();
      const inspector = page.getByLabel("Source inspector", { exact: true });
      await expect(inspector).toContainText("The chronicle");
      await inspector.getByRole("button", { name: "Close inspector" }).click();
      await neighbor.focus();
      await neighbor.press("Enter");
      await expect(graph).toContainText("Relationships of House Veyr");
      const explore = graph.getByRole("button", { name: "Open in Explore" });
      await page.getByRole("button", { name: "Refresh saved results" }).click();
      await expect(
        page.getByText("Reply saved", { exact: true }),
      ).toBeVisible();
      await expect(graph).toContainText("Relationships of House Veyr");
      await explore.focus();
      await explore.press("Enter");
      await expect(page).toHaveURL(
        historical
          ? /explore\?record=veyr&revision=3&timeline=main&at=0&conversation=/
          : /explore\?record=veyr&revision=7&timeline=main&conversation=/,
      );
      await expect(inspector).toContainText("House Veyr");
      await expect(inspector).toContainText(
        historical ? "Revision 3 · main · time 0" : "Revision 7 · main",
      );
      await inspector.getByRole("button", { name: "Close inspector" }).click();
      await page.getByRole("button", { name: "Back to conversation" }).click();
      await expect(page).toHaveURL(origin);
      await expect(explore).toBeFocused();
      await expect(graph).toContainText("Relationships of House Veyr");
      expect(
        state.calls.filter((c) => c.path.endsWith("/generate")),
      ).toHaveLength(1);
      await expect(page.locator(".wb-composer")).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await graph.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: test.info().outputPath(`relationships-${theme}-${width}.png`),
      });
      await graph.getByRole("button", { name: /Previous focus/ }).click();
      await expect(graph).toContainText("Relationships of King Aldric");
      await expect(
        graph.getByRole("combobox", { name: "Direction", exact: true }),
      ).toHaveValue("incoming");
      await graph.getByRole("button", { name: "Clear filters" }).click();
      await expect(
        graph.getByText("Filter relationships", { exact: true }),
      ).toBeVisible();
    });

    test(`change consequences ${theme} ${width}px require intent, evidence and explicit save`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const state = await fixture(page, {
        world: {
          role: "author",
          capabilities: { conversations: true, changePreview: true },
        },
        operations: [
          {
            action: "put",
            id: "aldric",
            record: {
              kind: "entity",
              id: "aldric",
              label: "King Aldric",
              type: "person",
              attributes: { description: "Survived the battle." },
            },
          },
        ],
      });
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await send(page, "Actually, King Aldric survived the Battle of Ashfall.");
      await page
        .getByRole("button", { name: "Prepare a draft change" })
        .click();
      expect(state.calls.some((c) => c.path.endsWith("/generate"))).toBe(false);
      await page.getByRole("button", { name: "Send message" }).click();
      const answer = page.getByRole("article", { name: "change response" });
      const preview = answer.getByRole("region", { name: "Change preview" });
      await preview
        .getByRole("button", { name: "Preview consequences" })
        .click();
      await expect(preview).toContainText(
        "The last ruler of the northern houses.",
      );
      await expect(preview).toContainText("Survived the battle.");
      await preview
        .getByRole("button", { name: "Event · Battle of Ashfall" })
        .click();
      const inspector = page.getByLabel("Source inspector", { exact: true });
      await expect(inspector).toContainText("Revision 7 · main");
      await inspector.getByRole("button", { name: "Close inspector" }).click();
      await answer
        .getByRole("textbox", { name: "Description", exact: true })
        .fill("Returned alive at dawn.");
      await expect(preview).toContainText("Returned alive at dawn.");
      expect(state.changes).toHaveLength(0);
      await expect(page.locator(".wb-composer")).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await preview.scrollIntoViewIfNeeded();
      await page.screenshot({
        path: test.info().outputPath(`change-${theme}-${width}.png`),
      });
      await answer.getByLabel("Proposal reason").fill("Revise the succession");
      await answer
        .getByRole("button", { name: "Save AI candidate as draft" })
        .click();
      await expect(preview).toContainText(
        "The saved proposal matches the preview.",
      );
      const origin = page.url();
      const review = answer.getByRole("button", {
        name: "Continue to proposal review",
      });
      await review.click();
      await page.getByRole("button", { name: "Back to conversation" }).click();
      await expect(page).toHaveURL(origin);
      await expect(review).toBeFocused();
      await expect(answer).toContainText("Returned alive at dawn.");
      expect(state.changes).toHaveLength(1);
      expect(
        state.calls.filter((c) => c.path.endsWith("/generate")),
      ).toHaveLength(1);
    });

    test(`creative journey ${theme} ${width}px preserves edited shared tasks through review`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const state = await fixture(page, {
        world: { role: "author", capabilities: { conversations: true } },
      });
      await page.evaluate((value) => {
        document.documentElement.dataset.theme = value;
      }, theme);
      await send(page, "Why did Aldric leave Ashfall?");
      const answer = page.getByRole("article", {
        name: "ask response",
        exact: true,
      });
      await expect(answer).toContainText("King Aldric");
      await answer
        .getByRole("button", { name: "Open source · aldric", exact: true })
        .click();
      const inspector = page.getByLabel("Source inspector", { exact: true });
      await expect(inspector).toContainText("Revision 7 · main");
      await page.screenshot({
        path: test.info().outputPath(`ask-source-${theme}-${width}.png`),
      });
      await inspector
        .getByRole("button", { name: "Ask AI about this", exact: true })
        .click();
      await expect(
        page.getByRole("button", { name: /Remove context · King Aldric/ }),
      ).toBeVisible();
      await send(page, "Who supported him?");
      const followup = state.calls
        .filter((c) => c.path.endsWith("/messages") && c.body)
        .at(-1).body.request;
      expect(followup).toMatchObject({
        text: "Who supported him?",
        intent: "ask",
        references: ["aldric"],
        revision: 7,
        timeline: "main",
        workflow: "canon_query",
      });
      expect(followup.question).toContain("aldric (revision 7, timeline main)");
      expect(
        state.calls.filter((c) => c.path.endsWith("/conversations") && c.body),
      ).toHaveLength(1);
      await send(page, "Create a diplomat from House Veyr");
      const draft = page
        .getByRole("article", { name: "create response", exact: true })
        .last();
      await draft.getByLabel("Name", { exact: true }).fill("Mara Veyr");
      await draft
        .getByRole("textbox", { name: "Description", exact: true })
        .fill("An older diplomat secretly loyal to Ashfall.");
      await draft
        .getByRole("button", { name: "Edit details · Mara Veyr", exact: true })
        .click();
      await expect(
        draft.getByRole("button", {
          name: "Refine this draft with AI",
          exact: true,
        }),
      ).toBeDisabled();
      await draft
        .getByLabel("Attributes value 2", { exact: true })
        .fill("Defend Ashfall");
      await draft
        .getByRole("button", { name: "Apply to working draft", exact: true })
        .click();
      await expect(draft.getByLabel("motivation", { exact: true })).toHaveValue(
        "Defend Ashfall",
      );
      await page
        .getByRole("button", { name: "Refresh saved results", exact: true })
        .click();
      await expect(draft.getByLabel("Name", { exact: true })).toHaveValue(
        "Mara Veyr",
      );
      await nav(page, "Explore");
      await page
        .getByRole("button", { name: "Back to conversation", exact: true })
        .click();
      await expect(
        draft.getByRole("textbox", { name: "Description", exact: true }),
      ).toHaveValue("An older diplomat secretly loyal to Ashfall.");
      await draft.getByLabel("Name", { exact: true }).focus();
      await page.keyboard.press("Tab");
      await expect(
        draft.getByRole("textbox", { name: "Description", exact: true }),
      ).toBeFocused();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      const composer = await page.locator(".wb-composer").boundingBox();
      expect(composer.y).toBeGreaterThanOrEqual(0);
      expect(composer.y + composer.height).toBeLessThanOrEqual(900);
      await page.screenshot({
        path: test.info().outputPath(`inline-draft-${theme}-${width}.png`),
      });
      await draft
        .getByRole("button", { name: "Refine this draft with AI", exact: true })
        .click();
      await send(page, "Make her loyalty to Ashfall explicit");
      const refinement = state.calls
        .filter((c) => c.path.endsWith("/messages") && c.body)
        .at(-1).body.request;
      expect(refinement.question).toContain('"label":"Mara Veyr"');
      expect(refinement.question).toContain('"motivation":"Defend Ashfall"');
      expect(refinement.question).toContain("NOT published evidence");
      const refined = page
        .getByRole("article", { name: "create response", exact: true })
        .last();
      await expect(
        refined.getByText("Compare with the draft you refined", {
          exact: true,
        }),
      ).toBeVisible();
      await refined.getByLabel("Name", { exact: true }).fill("Mara of Ashfall");
      await refined
        .getByLabel("Proposal reason", { exact: true })
        .fill("Introduce the diplomat");
      await refined
        .getByRole("button", {
          name: "Save AI candidate as draft",
          exact: true,
        })
        .click();
      await expect(refined).toContainText("Draft saved");
      expect(state.changes[0]).toMatchObject({
        baseRevision: 7,
        operations: [{ record: { label: "Mara of Ashfall" } }],
      });
      await refined
        .getByRole("button", {
          name: "Continue to proposal review",
          exact: true,
        })
        .click();
      const review = page.locator("article").filter({
        has: page.getByRole("heading", {
          name: "Introduce the diplomat",
          exact: true,
        }),
      });
      await review
        .getByRole("button", { name: "Submit for review", exact: true })
        .click();
      await expect(review).toContainText("Ready for review");
      expect(state.world.revision).toBe(7);
      expect(state.calls.some((c) => c.path.endsWith("/publish"))).toBe(false);
      await page
        .getByRole("button", { name: "Back to conversation", exact: true })
        .click();
      await expect(
        refined.getByRole("button", {
          name: "Save AI candidate as draft",
          exact: true,
        }),
      ).toHaveCount(0);
      await expect(refined.getByText(/Draft saved/)).toBeVisible();
      await page.screenshot({
        path: test.info().outputPath(`review-return-${theme}-${width}.png`),
      });
    });
  }

test("world menu keeps its trigger in place and dismisses without losing the workspace", async ({
  page,
}) => {
  await fixture(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  const trigger = page.getByRole("button", { name: "World menu", exact: true });
  const before = await trigger.boundingBox();
  await trigger.click();
  await page.screenshot({
    path: test.info().outputPath("world-menu-desktop.png"),
  });
  const after = await trigger.boundingBox();
  expect(Math.abs(after.x - before.x)).toBeLessThan(1);
  expect(Math.abs(after.y - before.y)).toBeLessThan(1);
  await expect(
    page.getByRole("button", { name: "World menu", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await trigger.press("Enter");
  await page.getByLabel("Question or creative direction").click();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Question or creative direction")).toBeFocused();
  await trigger.click();
  await trigger.press("Tab");
  await expect(
    page.getByRole("link", { name: "Browse all worlds" }),
  ).toBeFocused();
  await page.getByLabel("Open world").focus();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("Worlds opens a searchable library and browser history restores the selected route", async ({
  page,
}) => {
  await fixture(page);
  await page.getByRole("button", { name: "Worlds", exact: true }).click();
  await expect(page).toHaveURL(/#\/worlds$/);
  await expect(
    page.getByRole("heading", { name: "Your worlds", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".wb-world-card")).toHaveCount(2);
  await page.getByLabel("Find a world").fill("another");
  await expect(page.locator(".wb-world-card")).toHaveCount(1);
  await page.getByRole("link", { name: /Another world/ }).click();
  await expect(page).toHaveURL(/#\/worlds\/other-world\/workspace$/);
  await expect(page.getByLabel("Open world")).toHaveValue("other-world");
  await expect(page.getByLabel("Question or creative direction")).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Your worlds", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Find a world")).toHaveValue("another");
  await page.getByLabel("Find a world").fill("no matching world");
  await expect(page.getByText(/No loaded worlds match/)).toBeVisible();
  await page.getByLabel("Find a world").fill("");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: test.info().outputPath("worlds-desktop.png") });
});

test("world library and menu fit narrow viewports in both themes with long archived names", async ({
  page,
}) => {
  await fixture(page, {
    world: {
      name: "The long-forgotten kingdoms beyond the Shattered Empire and the northern sea "
        .repeat(2)
        .trim(),
      archived: true,
    },
  });
  for (const theme of ["light", "dark"]) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.getByRole("button", { name: "Worlds", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Your worlds", exact: true }),
      ).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      const trigger = page.getByRole("button", {
        name: "World menu",
        exact: true,
      });
      const before = await trigger.boundingBox();
      await trigger.click();
      const panel = page.getByRole("region", { name: "World actions" });
      await expect(panel).toBeVisible();
      const after = await trigger.boundingBox();
      expect(Math.abs(after.x - before.x)).toBeLessThan(1);
      expect(Math.abs(after.y - before.y)).toBeLessThan(1);
      const box = await panel.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(844);
      await panel
        .getByRole("button", { name: "Create a world", exact: true })
        .click();
      await expect(
        page.getByLabel("World name", { exact: true }),
      ).toBeFocused();
      if (width <= 390)
        await page.screenshot({
          path: test.info().outputPath(`world-menu-${width}-${theme}.png`),
        });
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      if (width <= 390)
        await page.screenshot({
          path: test.info().outputPath(`worlds-${width}-${theme}.png`),
        });
    }
  }
});

test("empty world library supports creation and closes its menu after success", async ({
  page,
}) => {
  const state = await fixture(page, { worlds: [], library: true });
  await page.getByRole("button", { name: "Worlds", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your next story starts here" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Create a world", exact: true })
    .click();
  await page.getByLabel("World name", { exact: true }).fill("A new beginning");
  await page.getByRole("button", { name: "Create world", exact: true }).click();
  await expect(page.getByLabel("Question or creative direction")).toBeVisible();
  await expect(page.getByRole("region", { name: "World actions" })).toHaveCount(
    0,
  );
  await expect(
    page.getByLabel("Open world").locator("option:checked"),
  ).toHaveText("A new beginning");
  expect(
    state.calls.filter((call) => call.path === "/api/worlds" && call.body),
  ).toHaveLength(1);
});

test("desktop conversation, pinned sources, edited generated draft and human review handoff", async ({
  page,
}) => {
  const state = await fixture(page);
  await send(page, "Who is Aldric?");
  await expect(
    page.getByText("Aldric ruled the northern houses.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Open source · aldric", exact: true })
    .click();
  const inspector = page.getByRole("complementary", {
    name: "Source inspector",
  });
  await expect(inspector).toContainText("The last ruler");
  await expect(inspector).toContainText("Revision 7 · main");
  await inspector.getByRole("button", { name: "Ask AI about this" }).click();
  await page
    .getByRole("button", { name: /Remove context · King Aldric/ })
    .click();
  await send(page, "Who ruled before him?");
  await expect(
    page.getByText("Aldric ruled the northern houses.", { exact: true }),
  ).toHaveCount(2);
  expect(
    state.calls.filter((c) => c.path.endsWith("/reason"))[1].body.question,
  ).toContain("Who is Aldric?");
  const transcript = await page
    .getByRole("log", { name: "Conversation" })
    .boundingBox();
  const composer = await page.locator(".wb-composer").boundingBox();
  expect(transcript.y + transcript.height).toBeLessThanOrEqual(composer.y);
  await page.screenshot({
    path: test.info().outputPath("workspace-desktop.png"),
    fullPage: true,
  });
  await page
    .getByRole("combobox", { name: "Intent", exact: true })
    .selectOption("create");
  await send(page, "Create a rival character");
  await page
    .getByRole("button", { name: "Edit draft in structured editor" })
    .click();
  await page
    .getByRole("button", { name: "Edit draft Rival", exact: true })
    .click();
  await page.getByLabel("Label", { exact: true }).fill("The Rival");
  await page.getByRole("button", { name: "Stage record", exact: true }).click();
  await page
    .getByLabel("Reason for change", { exact: true })
    .fill("Introduce a rival");
  await page
    .getByRole("button", { name: "Save draft proposal", exact: true })
    .click();
  const proposal = page.locator("article").filter({
    has: page.getByRole("heading", {
      name: "Introduce a rival",
      exact: true,
    }),
  });
  await expect(proposal).toContainText("Draft");
  expect(state.changes[0].baseRevision).toBe(7);
  expect(state.changes[0].operations[0].record.label).toBe("The Rival");
  await proposal
    .getByRole("button", { name: "Submit for review", exact: true })
    .click();
  await expect(proposal).toContainText("Ready for review");
  expect(state.calls.some((c) => c.path.endsWith("/publish"))).toBe(false);
  await nav(page, "Workspace");
  await expect(
    page.getByText("Aldric ruled the northern houses.", { exact: true }),
  ).toHaveCount(2);
  await page.getByLabel("Open world").selectOption("other-world");
  await expect(
    page.getByRole("heading", { name: "What happens next?" }),
  ).toBeVisible();
  await expect(
    page.getByText("Aldric ruled the northern houses.", { exact: true }),
  ).toHaveCount(0);
});

test("mobile keyboard navigation, ambiguity, error recovery and persistent story turns", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await fixture(page);
  await send(page, "Aldric survived");
  await expect(
    page.getByText(
      "Do you want to ask about published canon or prepare a change?",
    ),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Ask about this", exact: true })
    .click();
  await page
    .getByLabel("Question or creative direction")
    .press("Control+Enter");
  await expect(
    page.getByText("Aldric ruled the northern houses.", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Open source · aldric" }).click();
  await expect(
    page.getByRole("button", { name: "Close inspector" }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Close inspector" }).press("Escape");
  await expect(
    page.getByRole("button", { name: "Close inspector" }),
  ).toHaveCount(0);
  await send(page, "fail please");
  await expect(page.getByRole("alert")).toContainText(
    "AI is temporarily unavailable",
  );
  await page.getByRole("button", { name: "Edit and retry message" }).click();
  await expect(page.getByLabel("Question or creative direction")).toHaveValue(
    "fail please",
  );
  await nav(page, "Stories");
  await page.getByRole("button", { name: "Create story", exact: true }).click();
  await page
    .getByLabel("Story title", { exact: true })
    .fill("Ashfall adventure");
  await page
    .getByLabel("Premise", { exact: true })
    .fill("Arrive at the gates.");
  await page.getByRole("button", { name: "Start at revision 7" }).click();
  await page
    .getByText("Characters and session details", { exact: true })
    .click();
  await page
    .getByRole("button", { name: "Continue story in workspace" })
    .click();
  await page.getByRole("button", { name: "Send message", exact: true }).click();
  await expect(
    page
      .locator("p")
      .filter({ hasText: /^The gates of Ashfall open before you\.$/ }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Save candidate as provisional turn" })
    .click();
  await expect(
    page.getByText(/Turn saved as private session state/),
  ).toBeVisible();
  expect(state.sessions[0].version).toBe(1);
  await page
    .getByRole("button", { name: "Enter the city", exact: true })
    .click();
  await expect(page.getByLabel("Question or creative direction")).toHaveValue(
    "Enter the city",
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Authentication menu" }).click();
  await page.getByRole("button", { name: "Use Dark Mode" }).click();
  await page.getByRole("button", { name: "Authentication menu" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.screenshot({
    path: test.info().outputPath("workspace-mobile.png"),
    fullPage: true,
  });
  await nav(page, "Stories");
  await page.reload();
  await page.getByRole("button", { name: "Resume Ashfall adventure" }).click();
  await expect(
    page.getByText(/Pinned revision 7, timeline main, turn 1/),
  ).toBeVisible();
  await expect(
    page
      .locator("p")
      .filter({ hasText: /^The gates of Ashfall open before you\.$/ }),
  ).toBeVisible();
  expect(state.calls.some((c) => c.path.endsWith("/changes") && c.body)).toBe(
    false,
  );
});

test("scrolled desktop navigation and inspector remain below the sticky header", async ({
  page,
}) => {
  await fixture(page);
  await send(page, "Who is Aldric?");
  await page
    .getByRole("button", { name: "Open source · aldric", exact: true })
    .click();
  for (const size of [
    { width: 1280, height: 720 },
    { width: 1120, height: 600 },
  ]) {
    await page.setViewportSize(size);
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    for (const target of [
      page.getByRole("link", { name: "Workspace", exact: true }),
      page.getByRole("button", { name: "Close inspector", exact: true }),
    ]) {
      await expect
        .poll(() =>
          target.evaluate((element) => {
            const box = element.getBoundingClientRect();
            const header = document
              .querySelector(".topbar")
              .getBoundingClientRect();
            const hit = document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            );
            return (
              box.top >= header.bottom &&
              (hit === element || element.contains(hit))
            );
          }),
        )
        .toBe(true);
    }
  }
  await page
    .getByRole("button", { name: "Close inspector", exact: true })
    .click();
  await page.getByRole("link", { name: "Explore", exact: true }).click();
  await expect(
    page.getByRole("link", { name: "Explore", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});

test("required viewports contain routes and expose the complete empty composer", async ({
  page,
}) => {
  await fixture(page);
  for (const size of [
    { width: 320, height: 844 },
    { width: 390, height: 844 },
    { width: 768, height: 900 },
    { width: 1024, height: 900 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(size);
    for (const section of [
      "Workspace",
      "Explore",
      "Drafts & Proposals",
      "Stories",
      "World Settings",
    ]) {
      await nav(page, section);
      await page.waitForTimeout(100);
      await page.screenshot({
        path: test.info().outputPath(`route-${size.width}-${section}.png`),
      });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(size.width);
      if (section === "Workspace") {
        await page.screenshot({
          path: test
            .info()
            .outputPath(`empty-${size.width}x${size.height}.png`),
        });
        await expect
          .poll(() =>
            page.locator(".wb-composer").evaluate((node) => {
              const box = node.getBoundingClientRect();
              return box.top >= 0 && box.bottom <= window.innerHeight;
            }),
          )
          .toBe(true);
        await page.screenshot({
          path: test
            .info()
            .outputPath(`empty-${size.width}x${size.height}.png`),
        });
      }
    }
  }
});

test("mobile drawer and source sheet trap focus and preserve references across sections", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page);
  await send(page, "Who is Aldric?");
  const source = page.getByRole("button", { name: "Open source · aldric" });
  await source.click();
  const sheet = page.getByRole("dialog", { name: "Source inspector" });
  await expect(
    page.getByRole("button", { name: "Close inspector" }),
  ).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  expect(
    await sheet.evaluate((node) => node.contains(document.activeElement)),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(source).toBeFocused();
  await source.click();
  await sheet.getByRole("button", { name: "Ask AI about this" }).click();
  await expect(
    page.getByRole("button", { name: /Remove context · King Aldric/ }),
  ).toBeVisible();
  const toggle = page.getByRole("button", {
    name: "World navigation",
    exact: true,
  });
  await toggle.click();
  const drawer = page.getByRole("dialog", { name: "World", exact: true });
  await expect(
    drawer.getByRole("button", { name: "Close navigation" }),
  ).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  expect(
    await drawer.evaluate((node) => node.contains(document.activeElement)),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await nav(page, "Explore");
  await nav(page, "Workspace");
  await expect(
    page.getByText("Aldric ruled the northern houses.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Remove context · King Aldric/ }),
  ).toBeVisible();
});

test("archived proposal compares blue and green without JSON at every required width", async ({
  page,
}) => {
  const gate = {
    id: "gate",
    kind: "entity",
    label: "City gate",
    attributes: { description: "The city entrance", colour: "blue" },
  };
  const proposed = {
    ...gate,
    attributes: { ...gate.attributes, colour: "green" },
  };
  const state = await fixture(page, {
    world: {
      archived: true,
      name: "An extremely long archived world name that must remain accessible on the narrowest viewport",
    },
    records: [
      gate,
      {
        id: "settings",
        kind: "world_settings",
        label: "World settings",
        timeline: "main",
      },
    ],
    changes: [
      {
        id: "change",
        reason: "City gate: blue → green",
        status: "draft",
        author: "editor@example.test",
        baseRevision: 7,
        operations: [{ action: "put", id: "gate", record: proposed }],
        approvals: [],
        requiredApprovals: 1,
      },
    ],
    comparison: {
      baseRevision: 7,
      currentRevision: 7,
      records: [
        { id: "gate", base: gate, current: gate, proposed, conflict: false },
      ],
    },
  });
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await nav(page, "Drafts & Proposals");
    await page
      .getByRole("button", { name: "Compare proposal with current canon" })
      .click();
    const comparison = page.getByRole("group", { name: "Reconcile changes" });
    await expect(comparison).toContainText("Original");
    await expect(comparison).toContainText("Current canon");
    await expect(comparison).toContainText("Proposed");
    await expect(comparison).toContainText("blue");
    await expect(comparison).toContainText("green");
    await expect(
      page.getByText("0 of 1 required approvals.", { exact: true }),
    ).toBeVisible();
    if (width === 390 || width === 1440)
      await page.screenshot({
        path: test.info().outputPath(`comparison-${width}.png`),
        fullPage: true,
      });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await page.getByRole("button", { name: "Close comparison" }).click();
    await nav(page, "Explore");
    await expect(
      page.getByRole("heading", {
        name: "World settings World settings",
        exact: true,
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  expect(state.calls.some((c) => c.body && !c.path.endsWith("/reason"))).toBe(
    false,
  );
});

test("saved story opens directly on its scene and character selection uses the supported pin", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const session = {
    id: "saved",
    title: "Saved journey",
    pinnedRevision: 3,
    timeline: "main",
    version: 4,
    state: {},
    memory: {},
    definition: { premise: "A private premise", participants: ["aldric"] },
  };
  const state = await fixture(page, {
    sessions: [session],
    turns: [{ version: 4, narration: "You reach the old city gate." }],
  });
  await nav(page, "Stories");
  await page.getByRole("button", { name: "Resume Saved journey" }).click();
  const scene = page.getByRole("article", { name: "Saved scene" });
  await expect(scene).toContainText("You reach the old city gate.");
  const box = await scene.boundingBox();
  expect(box.y + box.height).toBeLessThan(844);
  await expect(page.getByLabel("Story title", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("story-mobile.png") });
  await page.getByLabel("Your action", { exact: true }).fill("Open the gate");
  await page
    .getByRole("button", { name: "Continue scene", exact: true })
    .click();
  await expect(
    page
      .locator("p")
      .filter({ hasText: /^The gates of Ashfall open before you\.$/ }),
  ).toBeVisible();
  expect(
    state.calls.find((c) => c.path.endsWith("/reason")).body,
  ).toMatchObject({
    workflow: "story_turn",
    revision: 3,
    sessionId: "saved",
    expectedVersion: 4,
  });
  expect(state.calls.some((c) => c.path.endsWith("/turns") && c.body)).toBe(
    false,
  );
  await page.getByRole("button", { name: "Back to story library" }).click();
  await page.getByRole("button", { name: "Create story", exact: true }).click();
  await page.getByLabel("Find characters or places").fill("Aldric");
  await page.getByRole("checkbox", { name: /King Aldric/ }).check();
  await expect(
    page.getByRole("button", { name: "Remove King Aldric" }),
  ).toBeVisible();
  expect(
    state.calls.filter((c) => c.query.kind === "entity").at(-1).query,
  ).toMatchObject({ revision: "7", timeline: "main", q: "Aldric" });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("reduced mobile viewport keeps the focused composer and send control usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page);
  const input = page.getByLabel("Question or creative direction");
  await input.focus();
  await page.setViewportSize({ width: 390, height: 500 });
  await input.fill("Who is Aldric?");
  await page.screenshot({ path: test.info().outputPath("reduced-mobile.png") });
  await expect
    .poll(() =>
      page.locator(".wb-composer").evaluate((node) => {
        const rect = node.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= window.innerHeight;
      }),
    )
    .toBe(true);
  await expect(input).toBeFocused();
  const send = page.getByRole("button", { name: "Send message", exact: true });
  const box = await send.boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(500);
  await send.click();
  await expect(
    page.getByText("Aldric ruled the northern houses.", { exact: true }),
  ).toBeVisible();
});

test("long replies and bounded multiline input preserve the composer and independent scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page, { answer: "A grounded fixture paragraph. ".repeat(180) });
  await send(page, "Who is Aldric?");
  await expect(
    page.getByRole("article", { name: "ask response" }),
  ).toBeVisible();
  const transcript = page.getByRole("log", { name: "Conversation" });
  expect(
    await transcript.evaluate((node) => node.scrollHeight > node.clientHeight),
  ).toBe(true);
  await transcript.evaluate((node) => {
    node.scrollTop = 0;
  });
  await page
    .getByLabel("Question or creative direction")
    .fill("A line of direction\n".repeat(20));
  await expect
    .poll(() =>
      page
        .locator(".wb-composer")
        .evaluate((node) => node.getBoundingClientRect().bottom <= innerHeight),
    )
    .toBe(true);
  expect(
    await page
      .getByLabel("Question or creative direction")
      .evaluate((node) => node.clientHeight < node.scrollHeight),
  ).toBe(true);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

for (const theme of ["light", "dark"]) {
  test(`the answer and Send remain on screen after submitting in a short ${theme} window`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 500 });
    await fixture(page, {
      world: { role: "author", capabilities: { conversations: true } },
    });
    await page.evaluate(
      (theme) => (document.documentElement.dataset.theme = theme),
      theme,
    );
    await send(page, "Who ruled the northern houses?");
    const answer = page.getByText("Aldric ruled the northern houses.", {
      exact: true,
    });
    await expect(answer).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole("button", { name: "Send message" }),
    ).toBeInViewport({ ratio: 1 });
    const area = await page.locator(".wb-thread").boundingBox();
    expect(area.height).toBeGreaterThan(200);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await page.screenshot({
      path: test.info().outputPath(`short-answer-${theme}.png`),
    });
  });
}

test("a failed shared message survives refresh and retries the same submission", async ({
  page,
}) => {
  const state = await fixture(page, {
    world: { role: "author", capabilities: { conversations: true } },
    failMessage: "Why did Aldric leave?",
  });
  await send(page, "Who is Aldric?");
  await expect(page.locator(".wb-response")).toHaveCount(1);
  await send(page, "Why did Aldric leave?");
  await expect(page.getByRole("alert")).toContainText("Message not saved");
  await page.getByRole("button", { name: "Refresh saved results" }).click();
  await expect(page.getByText("Reply saved", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit and retry message" }).click();
  await expect(page.getByLabel("Question or creative direction")).toHaveValue(
    "Why did Aldric leave?",
  );
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.locator(".wb-response")).toHaveCount(2);
  const posts = state.calls.filter(
    (c) => c.body && c.path.endsWith("/messages"),
  );
  expect(posts).toHaveLength(3);
  expect(posts[1].body).toEqual(posts[2].body);
});

test("browser history, graph and authored text follow the saved thread", async ({
  page,
}) => {
  const state = await fixture(page, {
    world: { role: "author", capabilities: { conversations: true } },
  });
  await send(page, "Who is Aldric?");
  await expect(page.locator(".wb-response")).toHaveCount(1);
  const first = page.url();
  const intent = page.getByRole("combobox", { name: "Intent", exact: true });
  await intent.selectOption("play");
  await expect(page.locator(".wb-saved-conversation")).toContainText(
    "Shared world conversation",
  );
  await intent.selectOption("auto");
  await nav(page, "Explore");
  await page.getByText("Timeline and history filters", { exact: true }).click();
  await page.getByLabel("Historical revision", { exact: true }).fill("3");
  await page.getByLabel("Fictional time", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Load canon", exact: true }).click();
  await expect(
    page.getByText(/Showing .*of .*records at revision 3/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Back to conversation" }).click();
  await page.getByRole("button", { name: "Relationships & timeline" }).click();
  await expect(page.locator(".wb-conversation .world-views")).toContainText(
    "Revision 7, timeline main, fictional time all times",
  );
  const graphCall = state.calls
    .filter((c) => c.path.endsWith("/canon") && !c.query.kind)
    .at(-1);
  expect(graphCall.query.revision).toBe("7");
  expect(graphCall.query.at).toBeUndefined();
  await send(page, "Why did he leave?");
  await expect(page.locator(".wb-response:visible")).toHaveCount(2);
  await expect(page).toHaveURL(first);
  await page
    .getByRole("button", { name: "New conversation", exact: true })
    .click();
  await send(page, "What is Ashfall?");
  await expect(page.locator(".wb-response:visible")).toHaveCount(1);
  const second = page.url();
  expect(second).not.toBe(first);
  await page.goBack();
  await page.goBack();
  await expect(page).toHaveURL(first);
  await expect(page.locator(".wb-user-message:visible .wb-prose")).toHaveText([
    "Who is Aldric?",
    "Why did he leave?",
  ]);
  await page.goForward();
  await page.goForward();
  await expect(page).toHaveURL(second);
  await expect(page.locator(".wb-user-message:visible .wb-prose")).toHaveText([
    "What is Ashfall?",
  ]);
  await page.goto(first);
  await page.reload();
  await expect(page.locator(".wb-user-message:visible .wb-prose")).toHaveText([
    "Who is Aldric?",
    "Why did he leave?",
  ]);
});

test("saving a generated turn preserves unsent narration and staged world work", async ({
  page,
}) => {
  const state = await fixture(page, {
    world: { role: "author", capabilities: { conversations: true } },
    sessions: [
      {
        id: "saved",
        title: "Saved journey",
        pinnedRevision: 3,
        timeline: "main",
        version: 4,
        state: {},
        memory: {},
      },
    ],
    turns: [{ version: 4, narration: "The old city gate." }],
  });
  await nav(page, "Drafts & Proposals");
  await page
    .getByRole("combobox", { name: "Record kind", exact: true })
    .selectOption("source");
  await page.getByLabel("Stable ID", { exact: true }).fill("notes");
  await page.getByLabel("Label", { exact: true }).fill("Witness notes");
  await page.getByRole("button", { name: "Stage record", exact: true }).click();
  await page.getByLabel("Reason for change", { exact: true }).fill("New notes");
  await nav(page, "Stories");
  await page.getByRole("button", { name: "Resume Saved journey" }).click();
  await page.getByText("Manual narration authoring", { exact: true }).click();
  await page.getByLabel("Next narration").fill("Manual unfinished narration");
  await page.getByLabel("Your action", { exact: true }).fill("Open the gate");
  await page
    .getByRole("button", { name: "Continue scene", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save candidate as provisional turn" })
    .click();
  await expect(page.getByText(/Turn saved as private/)).toBeVisible();
  expect(
    state.calls.find((c) => c.body && c.path.endsWith("/turns")).body
      .operations,
  ).toEqual([]);
  await expect(page.getByLabel("Next narration")).toHaveValue(
    "Manual unfinished narration",
  );
  await expect(
    page.getByText(/Saved writing belongs to a different story version/),
  ).toBeVisible();
  await nav(page, "Drafts & Proposals");
  await expect(
    page.getByRole("button", { name: "Remove from draft" }),
  ).toHaveCount(1);
  await expect(
    page.getByLabel("Reason for change", { exact: true }),
  ).toHaveValue("New notes");
});

test("the Council question offers an explicit filter that excludes outgoing influence", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 844 });
  const { calls } = await fixture(page, {
    world: { capabilities: { conversations: true } },
    answer: "House Veyr influences the Council.",
    citedIds: ["council", "court-influence", "guild-influence"],
    records: [
      { id: "group", kind: "type", label: "Faction" },
      {
        id: "council",
        kind: "entity",
        label: "Council of Ashfall",
        type: "group",
      },
      { id: "veyr", kind: "entity", label: "House Veyr", type: "group" },
      { id: "guild", kind: "entity", label: "River Guild", type: "group" },
      {
        id: "court-influence",
        kind: "relationship",
        subject: "veyr",
        target: "council",
        predicate: "influences",
        source: "source",
      },
      {
        id: "guild-influence",
        kind: "relationship",
        subject: "council",
        target: "guild",
        predicate: "influences",
        source: "source",
      },
    ],
  });
  await send(page, "Show me which factions influence the Council of Ashfall.");
  const graph = page.getByRole("region", { name: "Focused relationships" });
  const guild = graph.getByRole("button", { name: "Focus on River Guild" });
  await expect(guild).toBeVisible();
  await graph
    .getByRole("button", { name: "Filter to incoming influences · Faction" })
    .click();
  await expect(graph).toContainText("1 direct relationship");
  await expect(guild).toHaveCount(0);
  await expect(
    graph.getByRole("button", { name: "Focus on House Veyr" }),
  ).toBeVisible();
  await expect(graph.getByLabel("Other entity type")).toHaveValue("group");
  await expect(page.locator(".wb-composer")).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await graph.getByRole("button", { name: "Clear filters" }).click();
  await expect(guild).toBeVisible();
  expect(calls.filter((c) => c.path.endsWith("/generate"))).toHaveLength(1);
  expect(
    calls.filter((c) => c.path.endsWith("/changes") && c.body),
  ).toHaveLength(0);
});

test("saved graph restores its selected entity, filters and previous focus after reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await fixture(page, {
    world: { capabilities: { conversations: true, offlineDrafts: true } },
    records: [
      { id: "house", kind: "entity", label: "The Court", type: "person" },
      {
        id: "ally",
        kind: "relationship",
        label: "Court",
        subject: "house",
        target: "aldric",
        predicate: "backs",
        source: "source",
      },
    ],
  });
  await page
    .getByRole("button", { name: "Authentication menu" })
    .first()
    .click();
  await page.getByText(/App and offline writing/).click();
  await page
    .getByRole("button", { name: "Enable offline writing on this device" })
    .click();
  await expect(
    page.getByRole("button", { name: "Sync saved work" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await send(page, "Show relationships of King Aldric.");
  const graph = page.getByRole("region", { name: "Focused relationships" });
  await graph.getByRole("button", { name: "Focus on The Court" }).click();
  await graph.getByText("Filter relationships", { exact: true }).click();
  await graph
    .getByRole("combobox", { name: "Direction", exact: true })
    .selectOption("outgoing");
  await graph.getByRole("button", { name: "Apply filters" }).click();
  await expect(graph).toContainText("Filter relationships · filtered");
  await graph.getByRole("button", { name: "Keep view on this device" }).click();
  await expect(graph).toContainText("View kept on this device.");
  await page.reload();
  await graph.getByRole("button", { name: "Resume saved view" }).click();
  await expect(graph).toContainText("Relationships of The Court");
  await expect(
    graph.getByRole("combobox", { name: "Direction", exact: true }),
  ).toHaveValue("outgoing");
  await graph.getByRole("button", { name: /Previous focus/ }).click();
  await expect(graph).toContainText("Relationships of King Aldric");
  expect(state.calls.filter((c) => c.path.endsWith("/generate"))).toHaveLength(
    1,
  );
});

test("a single exported draft moves between browsers without replaying a save or changing the original answer", async ({
  page,
  browser,
}) => {
  const shared = { conversations: [], messages: [] };
  const options = {
    world: {
      role: "author",
      capabilities: { conversations: true, offlineDrafts: true },
    },
    shared,
  };
  async function enable(target) {
    await target
      .getByRole("button", { name: "Authentication menu" })
      .first()
      .click();
    await target.getByText(/App and offline writing/).click();
    await target
      .getByRole("button", { name: "Enable offline writing on this device" })
      .click();
    await expect(
      target.getByRole("button", { name: "Sync saved work" }),
    ).toBeVisible();
    await target.keyboard.press("Escape");
  }
  const first = await fixture(page, options);
  await enable(page);
  await send(page, "Create a diplomat");
  const draft = page.getByRole("article", { name: "create response" });
  await draft.getByLabel("Name", { exact: true }).fill("Mara");
  await draft.getByLabel("Proposal reason").fill("Negotiates a truce");
  await draft
    .getByRole("button", { name: "Keep version on this device" })
    .click();
  await draft.getByText("Device versions · 1").click();
  const download = page.waitForEvent("download");
  await draft.getByRole("button", { name: "Export version 1" }).click();
  const file = await (await download).path();
  const other = await browser.newContext({
    baseURL: test.info().project.use.baseURL,
    viewport: { width: 320, height: 844 },
  });
  try {
    const phone = await other.newPage();
    const second = await fixture(phone, options);
    await enable(phone);
    await phone.goto(page.url());
    const destination = phone.getByRole("article", { name: "create response" });
    await destination.getByText("Device versions · 0").click();
    const name = destination.getByLabel("Name", { exact: true });
    await name.fill("My current draft");
    const input = destination.getByLabel("Import a version for this answer");
    await input.setInputFiles(file);
    await expect(destination).toContainText("Version imported.");
    await expect(name).toHaveValue("My current draft");
    await input.setInputFiles(file);
    await expect(destination).toContainText("already on this device");
    await expect(destination).toContainText("Device versions · 1");
    expect(
      await phone.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    await phone.reload();
    await destination.getByText("Device versions · 1").click();
    await destination
      .getByRole("button", { name: "Restore version 1" })
      .click();
    await expect(name).toHaveValue("Mara");
    await expect(destination.getByLabel("Proposal reason")).toHaveValue(
      "Negotiates a truce",
    );
    expect(shared.messages[0].result.operations[0].record.label).toBe("Rival");
    expect(
      first.calls.filter((c) => c.path.endsWith("/generate")),
    ).toHaveLength(1);
    expect(
      second.calls.filter((c) => c.path.endsWith("/generate")),
    ).toHaveLength(0);
    expect([...first.changes, ...second.changes]).toEqual([]);
  } finally {
    await other.close();
  }
});

test("device versions survive reload and a lost proposal acknowledgement without regenerating", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const state = await fixture(page, {
    world: {
      role: "author",
      capabilities: { conversations: true, offlineDrafts: true },
    },
    loseFirstChange: true,
  });
  const menu = page
    .getByRole("button", { name: "Authentication menu" })
    .first();
  await menu.click();
  await page.getByText(/App and offline writing/).click();
  await page
    .getByRole("button", { name: "Enable offline writing on this device" })
    .click();
  const sync = page.getByRole("button", {
    name: "Sync saved work",
    exact: true,
  });
  await expect(sync).toBeVisible();
  await page.keyboard.press("Escape");
  await send(page, "Create a diplomat");
  const draft = page.getByRole("article", { name: "create response" });
  const name = draft.getByRole("textbox", { name: "Name", exact: true });
  const keep = draft.getByRole("button", {
    name: "Keep version on this device",
  });
  await name.fill("Mara of Ashfall");
  await draft.getByLabel("Proposal reason").fill("Original diplomat");
  await keep.click();
  await expect(draft).toContainText("Device versions · 1");
  await name.fill("Second name");
  await keep.click();
  await expect(draft).toContainText("Device versions · 2");
  await name.fill("Unkept edits");
  await draft.getByLabel("Proposal reason").fill("Recover after restart");
  await draft.getByRole("button", { name: "Edit details · Unkept edits" }).click();
  await draft.getByLabel("Attributes value 2", { exact: true }).fill("Unapplied vow");
  await expect(keep).toBeDisabled();
  await expect(draft).toContainText("Recovery copy saved on this device.");
  expect(state.changes).toHaveLength(0);
  await page.reload();
  const recover = draft.getByRole("button", { name: "Restore working edits" });
  await expect(recover).toHaveCount(1);
  await expect(name).not.toHaveValue("Unkept edits");
  await recover.focus();
  await page.keyboard.press("Enter");
  await expect(name).toHaveValue("Unkept edits");
  await expect(keep).toBeDisabled();
  await draft.getByRole("button", { name: "Resume detailed edits" }).click();
  await expect(draft.getByLabel("Attributes value 2", { exact: true })).toHaveValue("Unapplied vow");
  await draft.getByRole("button", { name: "Apply to working draft" }).click();
  await expect(draft.getByLabel("motivation", { exact: true })).toHaveValue("Unapplied vow");
  await expect(keep).toBeEnabled();
  await expect(draft.getByLabel("Proposal reason")).toHaveValue(
    "Recover after restart",
  );
  expect(state.changes).toHaveLength(0);
  await draft.getByText("Device versions · 2").click();
  await draft.getByRole("button", { name: "Restore version 1" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await draft.getByRole("button", { name: "Discard recovery copy" }).click();
  await expect(recover).toHaveCount(0);
  await expect(name).toHaveValue("Mara of Ashfall");
  await expect(draft.getByLabel("Proposal reason")).toHaveValue(
    "Original diplomat",
  );
  await draft
    .getByRole("button", { name: "Save AI candidate as draft" })
    .click();
  await expect(draft).toContainText("Saved on this device");
  await expect(draft).toContainText("Waiting to sync");
  await page.reload();
  await expect(draft).toContainText(
    /Proposal · Original diplomat · (Waiting to sync|Synced)/,
  );
  await expect(recover).toHaveCount(0);
  await expect(
    draft.getByRole("button", { name: "Save AI candidate as draft" }),
  ).toHaveCount(0);
  await menu.click();
  if (!(await sync.isVisible()))
    await page.getByText(/App and offline writing/).click();
  await sync.click();
  await expect(
    page.locator(".wb-device").getByText("Synced", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.reload();
  await draft.getByRole("button", { name: "Open linked proposal" }).click();
  await expect(page).toHaveURL(
    new RegExp("drafts\\?proposal=" + state.changes[0].id),
  );
  const saves = state.calls.filter(
    (c) => c.body && c.path.endsWith("/changes"),
  );
  expect(saves).toHaveLength(2);
  expect(saves[1].body).toEqual(saves[0].body);
  expect(saves[0].body).not.toHaveProperty("candidateKey");
  expect(state.changes).toHaveLength(1);
  expect(state.changes[0].operations[0].record.label).toBe("Mara of Ashfall");
  expect(state.calls.filter((c) => c.path.endsWith("/generate"))).toHaveLength(
    1,
  );
});

test("an offline turn gets a local receipt without claiming server confirmation", async ({
  page,
}) => {
  const state = await fixture(page, {
    world: {
      role: "author",
      capabilities: { conversations: true, offlineDrafts: true },
    },
    sessions: [
      {
        id: "saved",
        title: "Saved journey",
        pinnedRevision: 3,
        timeline: "main",
        version: 4,
        state: {},
        memory: {},
      },
    ],
    turns: [{ version: 4, narration: "The old city gate." }],
  });
  await page
    .getByRole("button", { name: "Authentication menu" })
    .first()
    .click();
  await page.getByText(/App and offline writing/).click();
  await page
    .getByRole("button", { name: "Enable offline writing on this device" })
    .click();
  await expect(
    page.getByRole("button", { name: "Sync saved work", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.reload();
  await nav(page, "Stories");
  await page.getByRole("button", { name: "Resume Saved journey" }).click();
  await page.getByLabel("Your action", { exact: true }).fill("Open the gate");
  await page
    .getByRole("button", { name: "Continue scene", exact: true })
    .click();
  const save = page.getByRole("button", {
    name: "Save candidate as provisional turn",
  });
  await expect(save).toBeVisible();
  await page.route("**/api/**", (route) => route.abort("internetdisconnected"));
  await save.click();
  await expect(page.getByText(/Turn saved on this device/)).toBeVisible();
  await expect(page.getByText("Waiting to sync")).toBeVisible();
  await expect(
    page.getByText(/Turn saved as private session state/),
  ).toHaveCount(0);
  expect(state.sessions[0].version).toBe(4);
});

test("document import shares an exact excerpt only on explicit proposal save", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 690 });
  const state = await fixture(page, { world: { role: "reader" } });
  const reads = [];
  await page.route("**/api/documents/object?*", async (route) => {
    const url = new URL(route.request().url());
    expect(url.origin).toBe(new URL(page.url()).origin);
    const key = url.searchParams.get("objectKey");
    reads.push(key);
    if (key === "denied")
      return route.fulfill({ status: 403, body: "Secret error" });
    if (key === "web")
      return route.fulfill({ contentType: "text/html", body: "Login page" });
    if (key === "large")
      return route.fulfill({
        contentType: "text/plain",
        body: "a".repeat(262145),
      });
    return route.fulfill({
      contentType: "text/plain; charset=UTF-8",
      body: "A witness saw snow.\r\nPrivate address",
    });
  });
  await nav(page, "Drafts & Proposals");
  await page.getByText("Import a source document", { exact: true }).click();
  const input = page.getByLabel("Document object key");
  const open = page.getByRole("button", { name: "Preview document" });
  for (const [key, message] of [
    ["../other", /exact object key/],
    ["denied", /sign in again/],
    ["web", /Choose a plain text/],
    ["large", /Choose a document up to/],
  ]) {
    await input.fill(key);
    await open.click();
    await expect(
      page.locator(".wb-document-source").getByRole("alert"),
    ).toContainText(message);
    await expect(page.getByLabel("Private document preview")).toHaveCount(0);
  }
  await input.fill("old notes/a+b?.txt");
  await open.click();
  const text = page.getByLabel("Private document preview");
  await expect(text).toHaveValue("A witness saw snow.\nPrivate address");
  expect(reads).toEqual(["denied", "web", "large", "old notes/a+b?.txt"]);
  await page.getByLabel("Source title").fill("Winter report");
  const stage = page.getByRole("button", { name: "Stage source for review" });
  await page.getByLabel("Passage to share").fill("It rained.");
  await expect(stage).toBeDisabled();
  await text.fill("An invented quote.");
  await text.selectText();
  await page.getByRole("button", { name: "Use selected text" }).click();
  await expect(page.getByLabel("Passage to share")).toHaveValue(
    "An invented quote.",
  );
  await expect(stage).toBeDisabled();
  await page.getByRole("button", { name: "Reset preview" }).click();
  await text.focus();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("Shift+End");
  await expect(text).toBeFocused();
  expect(
    await text.evaluate((el) => [el.selectionStart, el.selectionEnd]),
  ).toEqual([0, 19]);
  await page.getByRole("button", { name: "Use selected text" }).click();
  await expect(page.getByLabel("Passage to share")).toHaveValue(
    "A witness saw snow.",
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await stage.click();
  await expect(text).toHaveCount(0);
  expect(state.changes).toHaveLength(0);
  await page
    .getByLabel("Reason for change", { exact: true })
    .fill("Compare weather reports");
  await page.getByRole("button", { name: "Save draft proposal" }).click();
  await expect.poll(() => state.changes.length).toBe(1);
  const [draft] = state.changes;
  expect(draft.baseRevision).toBe(7);
  expect(draft.operations).toHaveLength(1);
  expect(draft.operations[0].record).toMatchObject({
    kind: "source",
    label: "Winter report",
    evidenceStatus: "reported",
    attributes: {
      description: "A witness saw snow.",
      documentSHA256: expect.stringMatching(/^[0-9a-f]{64}$/),
    },
  });
  expect(JSON.stringify(draft)).not.toMatch(/Private address|old notes/);
  expect(state.calls.some((c) => /generate|publish|approve/.test(c.path))).toBe(
    false,
  );
});
