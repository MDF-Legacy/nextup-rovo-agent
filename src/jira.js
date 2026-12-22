// Jira reads for NextUp (as the user, via @forge/api).
// "Who is blocked on you" comes from Jira issue links here: an issue that
// this issue BLOCKS contributes its assignee's name to `blocks`; an issue
// that BLOCKS this one lands in `blockedBy`. Teamwork Graph has no curated
// query for blocker links (see BUILD-PLAN.md, Gate 2), so issue links are
// the supported source — never faked, never guessed.
import api, { route } from "@forge/api";
import { rankNextUp } from "./ranking.mjs";

const FIELDS = "key,summary,priority,status,duedate,assignee,issuelinks";

// `names` maps issue key -> assignee display name (looked up separately,
// because link stubs carry no assignee). Only blockers that are not Done count.
function linkNames(issue, names = {}) {
  const blocks = [];
  const blockedBy = [];
  for (const link of issue.fields?.issuelinks || []) {
    if (link.type?.name === "Blocks" && link.outwardIssue) {
      const name = names[link.outwardIssue.key] || link.outwardIssue.key;
      blocks.push(name);
    }
    if (link.type?.name === "Blocks" && link.inwardIssue) {
      const cat = link.inwardIssue.fields?.status?.statusCategory?.key;
      if (cat !== "done") blockedBy.push(link.inwardIssue.key);
    }
  }
  return { blocks, blockedBy };
}

function toRankInput(issue, names) {
  const { blocks, blockedBy } = linkNames(issue, names);
  return {
    key: issue.key,
    title: issue.fields?.summary || issue.key,
    priority: issue.fields?.priority?.name || "Low",
    status: issue.fields?.status?.name || "",
    dueDate: issue.fields?.duedate || null,
    blockedBy,
    blocks,
    hasSpec: false, // set by the Confluence link check in a later step
  };
}

// Assignee display names for the issues these issues block.
async function assigneeNames(issues) {
  const keys = new Set();
  for (const i of issues) {
    for (const l of i.fields?.issuelinks || []) {
      if (l.type?.name === "Blocks" && l.outwardIssue?.key) keys.add(l.outwardIssue.key);
    }
  }
  if (keys.size === 0) return {};
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jql: `key in (${[...keys].join(",")})`,
      fields: ["assignee"],
      maxResults: 100,
    }),
  });
  if (!res.ok) return {}; // fall back to keys, never guess a name
  const data = await res.json();
  const out = {};
  for (const i of data.issues || []) {
    if (i.fields?.assignee?.displayName) out[i.key] = i.fields.assignee.displayName;
  }
  return out;
}

// All open issues assigned to the signed-in user, ranked by the deterministic engine.
export async function fetchRankedForUser() {
  const jql = "assignee = currentUser() AND statusCategory != Done ORDER BY duedate ASC";
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jql, fields: FIELDS.split(","), maxResults: 50 }),
  });
  if (!res.ok) throw new Error(`Jira search failed (${res.status})`);
  const data = await res.json();
  const names = await assigneeNames(data.issues || []);
  const issues = (data.issues || []).map((i) => toRankInput(i, names));
  return rankNextUp(issues);
}

// One issue with its links + recent comments, for handoff briefings.
export async function fetchIssueDetail(key) {
  const res = await api
    .asUser()
    .requestJira(route`/rest/api/3/issue/${key}?fields=summary,description,assignee,reporter,status,priority,duedate,issuelinks,comment`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not read ${key} (${res.status})`);
  const issue = await res.json();
  const { blocks, blockedBy } = linkNames(issue, await assigneeNames([issue]));
  const comments = (issue.fields?.comment?.comments || []).slice(-5).map((c) => ({
    author: c.author?.displayName || "unknown",
    created: c.created,
    body: (c.body?.content || [])
      .flatMap((n) => n.content || [])
      .map((n) => n.text || "")
      .join(" ")
      .slice(0, 300),
  }));
  return {
    key: issue.key,
    title: issue.fields?.summary || issue.key,
    status: issue.fields?.status?.name || "",
    assignee: issue.fields?.assignee?.displayName || null,
    reporter: issue.fields?.reporter?.displayName || null,
    dueDate: issue.fields?.duedate || null,
    blocks,
    blockedBy,
    comments,
  };
}
