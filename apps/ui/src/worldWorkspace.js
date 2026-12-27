/** UI contracts adapt the existing /api/worlds responses; they grant no authority.
 * @typedef {'ask'|'create'|'change'|'play'|'check'|'narrative'} Intent
 * @typedef {'canon_query'|'canon_proposal'|'story_turn'|'narrative_generate'|'consistency_check'} Workflow
 * @typedef {{worldId:string,timeline:string,revision:number,at?:string}} Scope
 * @typedef {{action:'put'|'delete',id?:string,record?:{id:string,kind:string,[key:string]:unknown}}} Operation
 * @typedef {{answer:string,baseRevision:number,workflow:Workflow,citations:string[],operations:Operation[],unknown?:boolean,sessionId?:string,sessionVersion?:number,memorySummary?:string,choices?:Array<{id:string,label:string,direction:string}>}} ReasonResult
 * @typedef {{id:string,role:'user'|'assistant',intent:Intent,scope:Scope,text:string,question?:string,result?:ReasonResult}} Message
 */
export const sections = {
  workspace: "Workspace",
  explore: "Explore",
  drafts: "Drafts & Proposals",
  stories: "Stories",
  settings: "World Settings",
};
export const workflows = {
  ask: "canon_query",
  create: "canon_proposal",
  change: "canon_proposal",
  play: "story_turn",
  check: "consistency_check",
  narrative: "narrative_generate",
};
export function readWorldRoute(hash = window.location.hash) {
  try {
    const [path, query = ""] = hash.replace(/^#/, "").split("?");
    const [, root, worldId, section] = path.split("/");
    if (root !== "worlds") return {};
    return {
      worldId: decodeURIComponent(worldId || ""),
      section: Object.hasOwn(sections, section) ? section : "workspace",
      params: new URLSearchParams(query),
    };
  } catch {
    return {};
  }
}
export function worldHref(worldId, section = "workspace", params = {}) {
  const query = new URLSearchParams(
    Object.entries(params).filter(
      ([, v]) => v !== undefined && v !== null && v !== "",
    ),
  );
  return `#/worlds/${encodeURIComponent(worldId)}/${section}${query.size ? `?${query}` : ""}`;
}
export function pinParams(scope, extra = {}) {
  const params = new URLSearchParams({
    revision: String(scope.revision),
    timeline: scope.timeline,
    ...extra,
  });
  if (scope.at != null && scope.at !== "") params.set("at", String(scope.at));
  return params;
}

export function relationshipWords(text) {
  return (
    (text || "")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu)
      ?.join(" ") || ""
  );
}

// Only interpret the submitted question. The API's scoped choices must still
// resolve the verb and type to exactly one published filter apiece.
const relationshipVerbs = ["influence", "support", "oppose", "advise", "back"];
export function relationshipFilterHint(question) {
  const text = relationshipWords(question).replace(/^show me /, "");
  if (
    !/^(which|what) /.test(text) ||
    /\b(not|never|except|and|or)\b/.test(text)
  )
    return;
  const body = text.slice(text.indexOf(" ") + 1);
  const matches = [];
  function match(type, focus, direction, verb) {
    if (type && focus) matches.push({ type, focus, direction, verb });
  }
  for (const verb of relationshipVerbs) {
    const past = verb.endsWith("e") ? verb + "d" : verb + "ed";
    for (const form of [verb, verb + "s"]) {
      const parts = body.split(` ${form} `);
      if (parts.length === 2) match(...parts, "incoming", verb);
    }
    if (body.endsWith(" " + verb)) {
      const parts = body.slice(0, -verb.length - 1).split(" does ");
      if (parts.length === 2) match(...parts, "outgoing", verb);
    }
    const passive = body.split(` are ${past} by `);
    if (passive.length === 2) match(...passive, "outgoing", verb);
    const suffix = ` ${past} by`;
    if (body.endsWith(suffix)) {
      const parts = body.slice(0, -suffix.length).split(" is ");
      if (parts.length === 2) match(...parts, "incoming", verb);
    }
  }
  return matches.length === 1 ? matches[0] : undefined;
}

export function citationScope(citation, worldId) {
  if (typeof citation !== "string") return null;
  const parts = citation.split(":");
  if (
    parts.length !== 4 ||
    parts[0] !== worldId ||
    !/^\d+$/.test(parts[1]) ||
    !Number.isSafeInteger(Number(parts[1])) ||
    !parts[2] ||
    !parts[3]
  )
    return null;
  return {
    worldId,
    revision: Number(parts[1]),
    timeline: parts[2],
    id: parts[3],
  };
}
export function detectIntent(text) {
  if (/^(create|invent|design|draft)\b/i.test(text.trim())) return "create";
  if (
    /^(change|replace|revise|update|remove|delete|suggest a change)\b/i.test(
      text.trim(),
    )
  )
    return "change";
  if (/^(play|start an adventure|continue (the )?story)\b/i.test(text.trim()))
    return "play";
  if (/^(check|find inconsistencies)\b/i.test(text.trim())) return "check";
  if (
    /^(who|what|when|where|why|how|is|are|did|does|tell|show|explain|list|explore)\b|\?\s*$/i.test(
      text.trim(),
    )
  )
    return "ask";
  return null; // Ambiguous assertions require an explicit intent before inference.
}
export function conversationQuestion(text, messages, references, draft) {
  const previous = messages
    .filter((m) => m.role === "user")
    .slice(-3)
    .map((m) => m.text.slice(0, 350));
  const context = references
    .map((r) => `${r.id} (revision ${r.revision}, timeline ${r.timeline})`)
    .join(", ");
  const prefix = [
    draft
      ? `Working draft to refine (unapproved user working material, NOT published evidence; return a complete replacement candidate, preserving unchanged operations and identities):\n${JSON.stringify(draft.operations)}`
      : "",
    previous.length
      ? `Earlier user requests (conversation context, not canon):\n${previous.join("\n")}`
      : "",
    context
      ? `Referenced record IDs (retrieve authorised evidence; do not assume facts): ${context}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");
  const result = prefix ? `${prefix}\nCurrent request:\n${text}` : text;
  if (new TextEncoder().encode(result).length > 4000)
    throw new Error(
      draft
        ? "This draft and direction exceed the 4,000-byte limit. Shorten the draft or continue with inline editing; nothing was sent."
        : "This request and its context exceed the 4,000-byte limit. Shorten the message or start a new conversation.",
    );
  return result;
}

export function humanLabel(value = "") {
  const labels = {
    world_settings: "World settings",
    established_account: "Established account",
    author: "Author",
    reader: "Reader",
    entity: "Character or place",
    type: "Record category",
    fact: "Fact",
    relationship: "Relationship",
    source: "Source",
    timeline: "Timeline",
    event: "Event",
    rule: "World rule",
    ready_for_review: "Ready for review",
  };
  return (
    labels[value] ||
    value
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replaceAll("_", " ")
      .replace(/^./, (c) => c.toUpperCase())
  );
}
