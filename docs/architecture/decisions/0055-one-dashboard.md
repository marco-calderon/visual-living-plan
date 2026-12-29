# ADR 0055: The General and Detailed views are the dashboard

- Status: Accepted. The list follows the period since [ADR 0056](0056-time-filter.md)
- Date: 2026-12-28
- Replaces: the page of its own and its address in [ADR 0052](0052-progress-page.md), and the local dashboard without React in [ADR 0049](0049-plan-projects.md), [ADR 0050](0050-manage-projects.md), and [ADR 0051](0051-move-plans-between-projects.md)

## Context

The Progress page of ADR 0052 listed the same plans as the dashboard, in the same sections, with the same tabs. Marco asked to replace the dashboard with the new views (PLAN-23). The dashboard had what the Progress page did not: search, the plan's actions, projects, drag, selection, and the activity numbers.

The dashboard also existed twice. The hosted app had a React page, and the local service had a script that made the same rows with DOM calls and inlined shared helpers with `toString()`. Each change had to be made in both.

## Decision

- **One page at `/dashboard`, on both servers.** `client/dashboard/DashboardPage.tsx` is a React page. The hosted route and the local entry give it a source: how it reads the plans, how it learns of changes, and where its requests go. `/progress` redirects to it. The local script is gone.
- **General is the list, Detailed is the canvas.** General has everything the old dashboard had. Detailed stays read-only: it has no search, no selection, and no actions.
- **The actions are in the open row, below its diagram.** One row is open at a time, as before. The row's phase bar and counts are gone, because the line of steps says the same.
- **The list does not depend on the period.** It has the open plans and the plans that finished in the last 30 days. *Today*, *Week*, and *Month* change only the activity numbers.
- **The status choices are gone.** Active, Idle, Executed, and Interrupted repeated the tabs. *Group by project* stays.
- **The local service sends everything in one answer.** `GET /api/progress` has the plans with their steps, the projects, and the numbers of all three periods (not the numbers since ADR 0056). The page reads it every 4 seconds while it is in sight. `GET /api/dashboard` stays for the terminal dashboard.

## Consequences

- The local dashboard needs the client build, as plan pages do. The npm package and the Mac app contain it.
- A plan that finished more than 30 days ago is in no list. Its saved run stays in the local store, and its page on the host stays where it is.
- The diagrams are a chunk of their own. The page loads it when it is idle, so a row opens at its full height.
