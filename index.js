// NextUp — Rovo agent actions + UI resolver.
// The ranking itself lives in ranking.mjs (pure + tested). These handlers
// only fetch data and hand it to the engine; the LLM never ranks.
import * as ResolverNS from "@forge/resolver";
import { fetchRankedForUser, fetchIssueDetail } from "./jira.js";
import { rankNextUp } from "./ranking.mjs";


// Action: get-next-up — "What should I work on next?"
// Rovo passes (payload, context). The asker is always the signed-in user, so
// the Jira search uses currentUser() as that user (asUser); we never trust a
// name the model passes in.
export async function getNextUp() {
  try {
    const result = await fetchRankedForUser();
    return {
      ...result,
      note: result.ranked.length === 0
        ? "Nothing open is assigned to you."
        : "Ranked by a fixed formula: due date (40) + who is blocked on you (35) + priority (25), minus 10 if its dependency is not done yet.",
    };
  } catch (e) {
    return { error: `I could not read your work items: ${e.message}` };
  }
}

// Action: get-handoff — one-page briefing for a reassigned / picked-up ticket.
export async function getHandoff(payload) {
  const key = String(
    payload?.issueKey || payload?.context?.jira?.issueKey || "",
  ).trim().toUpperCase();
  if (!key) return { error: "Which work item? Give me a key such as PROJ-142." };
  try {
    const detail = await fetchIssueDetail(key);
    if (!detail) return { error: `${key} does not exist or you cannot see it.` };
    const ranked = rankNextUp([
      {
        key: detail.key,
        title: detail.title,
        priority: "Medium",
        status: detail.status,
        dueDate: detail.dueDate,
        blockedBy: detail.blockedBy,
        blocks: detail.blocks,
        hasSpec: false,
      },
    ]);
    return {
      issue: detail,
      rankCard: ranked.ranked[0] || null,
      briefing: {
        whatHappened: detail.comments.map((c) => `${c.author}: ${c.body}`),
        openQuestions: detail.blockedBy.length > 0
          ? [`Blocked by ${detail.blockedBy.join(", ")} — check whether that work is done.`]
          : [],
        whoToAsk: [detail.reporter, detail.assignee].filter(Boolean),
      },
    };
  } catch (e) {
    return { error: `I could not build a briefing for ${key}: ${e.message}` };
  }
}

// Action: draft-next-action — draft a status update / comment from the reason.
export async function draftNextAction(payload) {
  const key = String(payload?.issueKey || "").trim().toUpperCase();
  if (!key) return { error: "Which work item? Give me a key such as PROJ-142." };
  try {
    const detail = await fetchIssueDetail(key);
    if (!detail) return { error: `${key} does not exist or you cannot see it.` };
    const ranked = rankNextUp([
      {
        key: detail.key,
        title: detail.title,
        priority: "Medium",
        status: detail.status,
        dueDate: detail.dueDate,
        blockedBy: detail.blockedBy,
        blocks: detail.blocks,
        hasSpec: false,
      },
    ]);
    const card = ranked.ranked[0];
    const blockerBit = detail.blocks.length > 0
      ? ` This unblocks ${detail.blocks.join(", ")}.`
      : "";
    return {
      issueKey: key,
      draft: `Update on ${key} (${detail.title}): ${card ? card.reasonLine : ""}${blockerBit} Next step: pick it up now and post progress here.`,
    };
  } catch (e) {
    return { error: `I could not draft an action for ${key}: ${e.message}` };
  }
}

// UI resolver shared by the dashboard gadget and the "My Next Up" full page.
const Resolver = ResolverNS.default?.default ?? ResolverNS.default;
const resolver = new Resolver();
resolver.define("get-next-up", async () => {
  try {
    return await fetchRankedForUser();
  } catch (e) {
    return { error: `Could not load your list: ${e.message}` };
  }
});

export const handler = resolver.getDefinitions();
export { handler as resolver };
