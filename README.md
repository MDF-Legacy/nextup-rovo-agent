# NextUp — Codegeist 2026 scaffold (day 1)

A Rovo agent that tells each teammate what to work on next.
Tagline: "The right work, at the right moment."

## Status (2026-12-04, day 1)
- ✅ Gate 2 (Teamwork Graph): REACHABLE via supported Forge APIs (Preview).
  See `../BUILD-PLAN.md`.
- 🔴 Gate 1 (Atlassian account + dev site): BLOCKED — no Atlassian login in the
  APEX Browser, no dev site. Needs Origo (see BUILD-PLAN.md).
- ✅ Toolchain: Forge CLI 16.0.0 on portable Node 22.23.5
  (`C:\tools\node22\node-v22.23.5-win-x64\`, system Node 26 untouched).
  (Node 22.21.0 also installed at `C:\tools\node22\node-v22.21.0-win-x64\`
  as a fallback; Forge 16 refuses it — it needs Node ^22.23.4.)
- ✅ Ranking engine: `src/ranking.mjs`, 9/9 tests pass (`node --test`).
- 🟡 Scaffold: manifest + handlers + gadget/full-page UI written by hand
  (no `forge create` — it needs an Atlassian login). `forge deploy` /
  `forge install` are pending Origo's account + dev site.

## Layout
```
manifest.yml            # rovo:agent + 3 actions + jira:dashboardGadget + global:fullPage
package.json            # @forge/api 8.4.0, @forge/react, @forge/resolver
prompts/prompt.md       # the agent prompt (actions only, never invents a rank)
src/
  index.js              # Rovo action handlers + UI resolver
  ranking.mjs           # PURE deterministic ranking engine (tested, no Atlassian)
  twg.js                # Teamwork Graph client (curated queries, paging, retries)
  jira.js               # Jira reads: assigned issues + issue links (blocks/blockedBy)
  frontend/index.jsx    # UI Kit 2 "My Next Up" list (gadget + full page)
test/
  ranking.test.mjs      # node --test, 9 tests
```

## Ranking formula (exact — see src/ranking.mjs)
score = due (max 40) + blocked (max 35) + priority (max 25) − blockedBy penalty (10)
- due: overdue 40, today 38, tomorrow 35, +2d 32, +3d 30, ≤7d 25, ≤14d 15, ≤30d 8, >30d 3, none 0
- blocked: 12 per person/issue blocked on this, capped at 35
- priority: Highest 25, High 20, Medium 12, Low 5, Lowest 2, unknown 5
- ties: earlier due date, then issue key. Top 5. Done/Closed/Resolved excluded.

## Commands (on the PC, Node 22.23.5)
```
C:\tools\node22\node-v22.23.5-win-x64\npm.cmd install
C:\tools\node22\node-v22.23.5-win-x64\node.exe --test test/ranking.test.mjs
C:\tools\node22\node-v22.23.5-win-x64\forge.cmd lint
```
After Origo creates the Atlassian account + dev site (Standard/Premium trial,
so Rovo is included) and runs `forge login`:
```
forge register        # fills in the real app id in manifest.yml
forge deploy
forge install         # pick jira; org admin approves the graph scopes
```

## "Blocked on you" source
Teamwork Graph has no curated query for blocker links, so `blocks` /
`blockedBy` come from Jira issue links (`Blocks` / `is blocked by`) via
`read:jira-work` — the supported source. Teamwork Graph is still used for
assigned work, teams, members and comments (see src/twg.js).
