# ADR 0051: Plans are dragged and selected to change project, and a project can be empty

- Status: Accepted
- Date: 2026-12-28

## Context

A plan changed project only from the open row, one plan at a time ([ADR 0049](0049-plan-projects.md)). A project existed only while a plan named it, so a person could not make one first ([ADR 0050](0050-manage-projects.md)). Marco asked to move several plans together, to create an empty project, and to drag plans between projects, all on a computer and on a phone. The first version also had a tray of projects at the bottom of the window. Marco then chose to drop on sections only, to keep the row's layout while it moves up and down only, and to start a selection only from a menu action.

## Decision

- **One request moves plans.** `PUT /api/account/projects/plans` and `PUT /api/dashboard/projects/plans` take `{ plans, project }` for 1 to 500 plans, and answer with the ids that moved. A drag, a selection, and *Move to project* all use it. The request for one plan stays, for a page that an installed app kept.
- **A created project is a saved name.** The names are in `user_settings.meta.projectsCreated`, beside the renames. Such a project stays when its last plan leaves, follows a rename, and goes away with a merge or a removal. There is still no projects table.
- **Each dashboard answer lists every project**, so the empty sections and *Move to project* need no request of their own. The hosted app makes the list from the plan rows it reads already, and reads one more row, the settings, by its key.
- **The drag is our own code, on pointer events.** HTML drag and drop does not work with a finger on most phones, and a library would need React, which the local dashboard does not have. `dragPlans` in `src/dashboardDrag.ts` uses only the DOM, and both dashboards run it.
- **Only the height counts.** The row stays in its column, and the section at the height of the pointer takes the plan.
- **A finger holds a row for 350 ms first**, so a swipe still scrolls. Held and let go, nothing happens. A mouse drags after 6px.
- **A selection starts only from *Select plans*.** No gesture and no key starts it.
- **The rows wait for a drag.** A read that answers from the press on is drawn after the drop.
- **The keyboard and screen readers use *Select plans* and *Move to project*.** The drag is for a pointer only.

## Consequences

- A plan drops only on a section in the list. For a project whose plans are all outside the period or the tab, and for a new project, there is *Move to project*.
- Holding a plan's title on a phone no longer opens the browser's own menu for links.
- A poll of the hosted dashboard reads one more D1 row than after ADR 0050.
- Nothing undoes a move in one step. The message after it names the project, and the plans can be moved again.
- `test/projectGroupChecks.ts` runs the same checks, with a mouse and with a finger, on both dashboards.
