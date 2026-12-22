// Tests for the NextUp deterministic ranking engine (src/ranking.mjs).
// Run: node --test test/ranking.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { rankNextUp, scoreIssue, MAX_RESULTS } from "../src/ranking.mjs";

// Monday 2026-12-07: Friday that week is 2026-12-11 (4 days away).
const MONDAY = new Date("2026-12-07T09:00:00");

const fridayBlocker = {
  key: "PROJ-142",
  title: "Fix login crash on retry",
  priority: "Highest",
  status: "In Progress",
  dueDate: "2026-12-11", // Friday
  blockedBy: [],
  blocks: ["Ana"],
  hasSpec: true,
};

const lowNextMonth = {
  key: "PROJ-151",
  title: "Refresh empty-state copy",
  priority: "Low",
  status: "To Do",
  dueDate: "2027-01-15", // next month
  blockedBy: [],
  blocks: [],
  hasSpec: false,
};

test("(a) Friday issue blocking Ana outranks low-priority issue due next month", () => {
  const { ranked } = rankNextUp([lowNextMonth, fridayBlocker], MONDAY);
  assert.equal(ranked[0].key, "PROJ-142");
  assert.equal(ranked[1].key, "PROJ-151");
  assert.ok(ranked[0].score > ranked[1].score);
  // Exact formula check: due 25 (this week) + blocked 12 (1 person) + priority 25 = 62
  assert.deepEqual(ranked[0].scoreBreakdown, {
    due: 25,
    blocked: 12,
    priority: 25,
    blockedByPenalty: 0,
    total: 62,
  });
  // Low next month: due 3 (>30d) + blocked 0 + priority 5 = 8
  assert.equal(ranked[1].score, 8);
});

test("(a2) the same holds when the Friday issue is only High priority", () => {
  const high = { ...fridayBlocker, priority: "High" }; // 25 + 12 + 20 = 57
  const { ranked } = rankNextUp([lowNextMonth, high], MONDAY);
  assert.equal(ranked[0].key, "PROJ-142");
  assert.equal(ranked[0].score, 57);
});

test("(b) ties break deterministically: earlier due date, then key; same order every run", () => {
  const a = { key: "PROJ-202", title: "A", priority: "Medium", status: "To Do", dueDate: "2026-12-20", blockedBy: [], blocks: [], hasSpec: false };
  const b = { key: "PROJ-201", title: "B", priority: "Medium", status: "To Do", dueDate: "2026-12-18", blockedBy: [], blocks: [], hasSpec: false };
  const c = { key: "PROJ-200", title: "C", priority: "Medium", status: "To Do", dueDate: "2026-12-18", blockedBy: [], blocks: [], hasSpec: false };
  // All three score identically (due 15 + 0 + 12 = 27); order must be by
  // earlier due date first (Dec 18 pair), then by key: 200, 201, then 202.
  const first = rankNextUp([a, b, c], MONDAY).ranked.map((r) => r.key);
  const second = rankNextUp([c, a, b], MONDAY).ranked.map((r) => r.key);
  assert.deepEqual(first, ["PROJ-200", "PROJ-201", "PROJ-202"]);
  assert.deepEqual(second, first); // input order must not matter
});

test("(c) reason line and chips match the score", () => {
  const { ranked } = rankNextUp([fridayBlocker, lowNextMonth], MONDAY);
  const top = ranked[0];
  assert.equal(top.scoreBreakdown.blocked, 12);
  assert.equal(top.scoreBreakdown.due, 25);
  assert.match(top.reasonLine, /Ana is blocked on it/);
  assert.match(top.reasonLine, /due Friday/);
  assert.ok(top.chips.includes("Blocks Ana"), `chips: ${top.chips}`);
  assert.ok(top.chips.includes("Due Fri"), `chips: ${top.chips}`);
  assert.ok(top.chips.includes("P1"), `chips: ${top.chips}`);
  assert.ok(top.chips.includes("Has spec"), `chips: ${top.chips}`);
  assert.equal(top.urgency, "amber"); // 62 -> amber
  // The low item's reason must not claim a blocker or a Friday due date.
  const low = ranked[1];
  assert.doesNotMatch(low.reasonLine, /blocked/);
  assert.doesNotMatch(low.reasonLine, /Friday/);
  assert.ok(low.chips.includes("P4"));
});

test("(d) done issues are excluded, never ranked", () => {
  const done = { ...fridayBlocker, key: "PROJ-199", status: "Done" };
  const { ranked, excludedDone, totalConsidered } = rankNextUp([done, lowNextMonth], MONDAY);
  assert.equal(excludedDone, 1);
  assert.equal(totalConsidered, 1);
  assert.deepEqual(ranked.map((r) => r.key), ["PROJ-151"]);
});

test("(e) an issue blocked by an unfinished dependency loses 10 points", () => {
  const blocked = { ...fridayBlocker, key: "PROJ-143", blockedBy: ["PROJ-140"] };
  assert.equal(scoreIssue(blocked, MONDAY).total, 52); // 62 - 10
  assert.equal(scoreIssue(blocked, MONDAY).blockedByPenalty, 10);
  const { ranked } = rankNextUp([fridayBlocker, blocked], MONDAY);
  assert.equal(ranked[0].key, "PROJ-142");
  assert.match(ranked[1].reasonLine, /dependency is not done yet/);
  assert.ok(ranked[1].chips.includes("Blocked"));
});

test("(f) at most 5 cards are returned, highest first", () => {
  const many = Array.from({ length: 8 }, (_, i) => ({
    key: `PROJ-${300 + i}`,
    title: `Task ${i}`,
    priority: "Medium",
    status: "To Do",
    dueDate: `2026-12-${10 + i}`,
    blockedBy: [],
    blocks: [],
    hasSpec: false,
  }));
  const { ranked } = rankNextUp(many, MONDAY);
  assert.equal(ranked.length, MAX_RESULTS);
  assert.equal(MAX_RESULTS, 5);
  for (let i = 1; i < ranked.length; i++) {
    assert.ok(ranked[i - 1].score >= ranked[i].score);
  }
  assert.deepEqual(ranked.map((r) => r.rank), [1, 2, 3, 4, 5]);
});

test("(g) due-date buckets: overdue beats today beats this week; no due date scores 0", () => {
  const base = { key: "PROJ-1", title: "T", priority: "Medium", status: "To Do", blockedBy: [], blocks: [], hasSpec: false };
  assert.equal(scoreIssue({ ...base, dueDate: "2026-12-01" }, MONDAY).due, 40); // overdue
  assert.equal(scoreIssue({ ...base, dueDate: "2026-12-07" }, MONDAY).due, 38); // today
  assert.equal(scoreIssue({ ...base, dueDate: "2026-12-08" }, MONDAY).due, 35); // tomorrow
  assert.equal(scoreIssue({ ...base, dueDate: "2026-12-11" }, MONDAY).due, 25); // Friday
  assert.equal(scoreIssue({ ...base, dueDate: null }, MONDAY).due, 0); // none
});

test("(h) blocked score caps at 35 (3+ blockers)", () => {
  const base = { key: "PROJ-1", title: "T", priority: "Medium", status: "To Do", dueDate: null, blockedBy: [], hasSpec: false };
  assert.equal(scoreIssue({ ...base, blocks: ["Ana"] }, MONDAY).blocked, 12);
  assert.equal(scoreIssue({ ...base, blocks: ["Ana", "Ben"] }, MONDAY).blocked, 24);
  assert.equal(scoreIssue({ ...base, blocks: ["Ana", "Ben", "Cara", "Dan"] }, MONDAY).blocked, 35);
});
