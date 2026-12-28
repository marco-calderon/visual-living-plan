# ADR 0051: Plans are dragged and selected to change project, and a project can be empty

- Status: Accepted
- Date: 2026-12-28

## Context

A plan changed project only from the open row, one plan at a time ([ADR 0049](0049-plan-projects.md)). A project existed only while a plan named it, so a person could not make one first ([ADR 0050](0050-manage-projects.md)). Marco asked to move several plans together, to create an empty project, and to drag plans between projects, all on a computer and on a phone. He chose both places to drop, a section and a tray at the bottom of the window, and a selection mode with checks.

## Decision

- **One request moves plans.** `PUT /api/account/projects/plans` and `PUT /api/dashboard/projects/plans` take `{ plans, project }` for 1 to 500 plans, and answer with the ids that moved. A drag, a selection, and *Move to project* all use it. The request for one plan stays, for a page that an installed app kept.
- **A created project is a saved name.** The names are in `user_settings.meta.projectsCreated`, beside the renames. Such a project stays when its last plan leaves, follows a rename, and goes away with a merge or a removal. There is still no projects table.
- **Each dashboard answer lists every project**, so the tray and the empty sections need no request of their own. The hosted app makes the list from the plan rows it reads already, and reads one more row, the settings, by its key.
- **The drag is our own code, on pointer events.** HTML drag and drop does not work with a finger on most phones, and a library would need React, which the local dashboard does not have. `dragPlans` in `src/dashboardDrag.ts` uses only the DOM, and both dashboards run it.
- **A finger holds a row for 350 ms first**, so a swipe still scrolls. Held and let go, the row starts a selection. A mouse drags after 6px, and Cmd or Ctrl and a click starts a selection.
- **The rows wait for a drag.** A read that answers while a plan moves is drawn after the drop.
- **The keyboard and screen readers use *Select plans* and *Move to project*.** The tray and the frame are for a pointer only.

## Consequences

- Holding a plan's title on a phone no longer opens the browser's own menu for links.
- A poll of the hosted dashboard reads one more D1 row than after ADR 0050.
- Nothing undoes a move in one step. The message after it names the project, and the plans can be moved again.
- `test/projectGroupChecks.ts` runs the same checks, with a mouse and with a finger, on both dashboards.
