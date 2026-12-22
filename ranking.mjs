// NextUp ranking engine — PURE, DETERMINISTIC, no Atlassian calls, no LLM.
// Input:  a list of Jira issues (plain objects).
// Output: the top 5 ranked cards with a transparent score breakdown.
//
// Score (max 100) = dueScore (max 40) + blockedScore (max 35)
//                 + priorityScore (max 25) - blockedByPenalty (0 or 10).
// The LLM only ever writes the reason line from these same facts; it never
// invents a ranking. Ties break by earlier due date, then by issue key,
// so the order is identical on every run for the same input.

export const MAX_RESULTS = 5;

const DONE_STATUSES = new Set(["done", "closed", "resolved"]);

const PRIORITY_SCORES = {
  highest: 25,
  high: 20,
  medium: 12,
  low: 5,
  lowest: 2,
};

const PRIORITY_CHIP = {
  highest: "P1",
  high: "P2",
  medium: "P3",
  low: "P4",
  lowest: "P5",
};

export const URGENCY = { RED: "red", AMBER: "amber", GREY: "grey" };

export function urgencyFor(score) {
  if (score >= 70) return URGENCY.RED;
  if (score >= 45) return URGENCY.AMBER;
  return URGENCY.GREY;
}

// Whole days from `now` until the due date (negative = overdue).
export function daysUntil(dueDate, now = new Date()) {
  if (!dueDate) return null;
  const due = new Date(dueDate);
  if (Number.isNaN(due.getTime())) return null;
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((startOf(due) - startOf(now)) / 86400000);
}

export function dueScoreFor(dueDate, now = new Date()) {
  const days = daysUntil(dueDate, now);
  if (days === null) return 0;
  if (days < 0) return 40; // overdue
  if (days === 0) return 38; // due today
  if (days === 1) return 35; // due tomorrow
  if (days === 2) return 32;
  if (days === 3) return 30;
  if (days <= 7) return 25; // due this week
  if (days <= 14) return 15;
  if (days <= 30) return 8;
  return 3; // far out
}

export function blockedScoreFor(blocks) {
  const n = Array.isArray(blocks) ? blocks.length : 0;
  return Math.min(35, n * 12); // 1 blocker = 12, 2 = 24, 3+ = 35 (cap)
}

export function priorityScoreFor(priority) {
  const key = String(priority || "").trim().toLowerCase();
  if (key in PRIORITY_SCORES) return PRIORITY_SCORES[key];
  return 5; // unknown / missing priority counts as Low
}

export function priorityChipFor(priority) {
  const key = String(priority || "").trim().toLowerCase();
  return PRIORITY_CHIP[key] || "P4";
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function duePhrase(dueDate, now = new Date()) {
  const days = daysUntil(dueDate, now);
  if (days === null) return null;
  if (days < 0) return "it is overdue";
  if (days === 0) return "it is due today";
  if (days === 1) return "it is due tomorrow";
  const due = new Date(dueDate);
  if (days <= 7) return `it is due ${WEEKDAYS[due.getDay()]}`;
  return `it is due ${MONTHS[due.getMonth()]} ${due.getDate()}`;
}

export function dueChip(dueDate, now = new Date()) {
  const days = daysUntil(dueDate, now);
  if (days === null) return null;
  if (days < 0) return "Overdue";
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  const due = new Date(dueDate);
  if (days <= 7) return `Due ${WEEKDAYS[due.getDay()].slice(0, 3)}`;
  return `Due ${MONTHS[due.getMonth()]} ${due.getDate()}`;
}

// Blocks entries may be plain names ("Ana") or objects { name } / { key }.
export function blockerNames(blocks) {
  if (!Array.isArray(blocks)) return [];
  return blocks
    .map((b) => (typeof b === "string" ? b : b?.name || b?.key || ""))
    .map((s) => String(s).trim())
    .filter(Boolean);
}

export function buildChips(issue, now = new Date()) {
  const chips = [];
  const dc = dueChip(issue.dueDate, now);
  if (dc) chips.push(dc);
  const names = blockerNames(issue.blocks);
  if (names.length === 1) chips.push(`Blocks ${names[0]}`);
  else if (names.length > 1) chips.push(`Blocks ${names.length}`);
  chips.push(priorityChipFor(issue.priority));
  if (issue.hasSpec) chips.push("Has spec");
  if (Array.isArray(issue.blockedBy) && issue.blockedBy.length > 0) chips.push("Blocked");
  return chips;
}

// One deterministic plain-language sentence built ONLY from the scored facts.
// Narrative order is fixed: who is blocked, then when it is due, then the
// priority (chips already carry P1), with the blocked-by penalty as a tail
// clause. This matches the product example: "Ana is blocked on it and it
// is due Friday." Nothing here is invented — every clause maps to a score term.
export function buildReasonLine(issue, breakdown, now = new Date()) {
  const names = blockerNames(issue.blocks);
  const clauses = [];
  if (names.length === 1) clauses.push(`${names[0]} is blocked on it`);
  else if (names.length > 1) clauses.push(`${names.length} people are blocked on it`);
  const dp = duePhrase(issue.dueDate, now);
  if (dp) clauses.push(dp);
  if (clauses.length === 0) {
    const pKey = String(issue.priority || "").trim().toLowerCase();
    if (pKey === "highest" || pKey === "high") {
      clauses.push(`it is ${priorityChipFor(issue.priority)}`);
    }
  }
  if (clauses.length === 0) return "No due date, blockers or priority signal — lowest urgency.";
  let sentence = clauses.join(" and ");
  if (Array.isArray(issue.blockedBy) && issue.blockedBy.length > 0) {
    sentence += "; its dependency is not done yet";
  }
  return sentence.charAt(0).toUpperCase() + sentence.slice(1) + ".";
}

export function scoreIssue(issue, now = new Date()) {
  const due = dueScoreFor(issue.dueDate, now);
  const blocked = blockedScoreFor(issue.blocks);
  const priority = priorityScoreFor(issue.priority);
  const blockedByPenalty =
    Array.isArray(issue.blockedBy) && issue.blockedBy.length > 0 ? 10 : 0;
  const total = Math.max(0, due + blocked + priority - blockedByPenalty);
  return { due, blocked, priority, blockedByPenalty, total };
}

function dueSortValue(dueDate) {
  if (!dueDate) return Number.POSITIVE_INFINITY; // no due date sorts last
  const t = new Date(dueDate).getTime();
  return Number.isNaN(t) ? Number.POSITIVE_INFINITY : t;
}

export function isDone(issue) {
  return DONE_STATUSES.has(String(issue.status || "").trim().toLowerCase());
}

/**
 * Rank open issues for one person. Returns:
 * { ranked: [{rank,key,title,score,scoreBreakdown,reasonLine,chips,urgency,...}],
 *   totalConsidered, excludedDone }
 * `now` is injectable so tests (and the demo) are deterministic.
 */
export function rankNextUp(issues, now = new Date()) {
  const list = Array.isArray(issues) ? issues : [];
  let excludedDone = 0;
  const scored = [];
  for (const issue of list) {
    if (isDone(issue)) {
      excludedDone += 1;
      continue;
    }
    const scoreBreakdown = scoreIssue(issue, now);
    scored.push({
      key: issue.key,
      title: issue.title,
      status: issue.status,
      priority: issue.priority,
      dueDate: issue.dueDate || null,
      blocks: blockerNames(issue.blocks),
      blockedBy: Array.isArray(issue.blockedBy) ? issue.blockedBy : [],
      hasSpec: Boolean(issue.hasSpec),
      score: scoreBreakdown.total,
      scoreBreakdown,
      reasonLine: buildReasonLine(issue, scoreBreakdown, now),
      chips: buildChips(issue, now),
      urgency: urgencyFor(scoreBreakdown.total),
    });
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const da = dueSortValue(a.dueDate);
    const db = dueSortValue(b.dueDate);
    if (da !== db) return da - db;
    return String(a.key).localeCompare(String(b.key));
  });
  const ranked = scored.slice(0, MAX_RESULTS).map((item, i) => ({ rank: i + 1, ...item }));
  return { ranked, totalConsidered: scored.length, excludedDone };
}
