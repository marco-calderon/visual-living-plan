# ADR 0049: Plans are grouped by project on the dashboard

- Status: Accepted
- Date: 2026-12-27

## Context

The dashboards listed every plan in one flat list. With many open plans from several repositories, a person could not see which plans belong together. Marco approved one collapsible section per project, where the agent sets the project and the person can change it (PLAN-15).

## Decision

- **A project is a name on a plan.** There is no projects table. A project exists while a plan names it. Two names that differ only in capitals are one project, and a name has at most 60 characters.
- **Three sources, in order.** The person's choice on the dashboard, then `project:` in the plan's frontmatter, then the Git repository name. The host has no repository, so it stops after the second. An empty choice is "No project", and it wins too.
- **Both are kept in `plans.meta`.** `project` is what the newest version says, written with the progress when a version is published. `projectChoice` is the person's choice, written only by `PUT /api/account/plans/:id/project` and, locally, `PUT /api/dashboard/plans/:id/project`. Publishing never touches it. No migration is needed, and the dashboard reads no more D1 rows than before.
- **The hosted `serve_plan` asks for a project** when the plan names none and the person chose none. The answer lists the names in use, so agents settle on one name.
- **Grouping happens on the page.** Tabs, counts, and row order inside a section stay the same. The device remembers the Group by project choice and the collapsed sections in `localStorage`.

## Consequences

- Hosted plans published before this version are under "No project" until they are published again or moved. When no plan has a project, the dashboard shows the flat list as before.
- Finished local runs from before this version know only their Git folder, so they are listed under the folder's name when it differs from the repository's.
- No project can be called "No project": that name counts as none.
- A project cannot be renamed or deleted at once: each plan is moved on its own. [ADR 0050](0050-manage-projects.md) changed this.
- A plan file moved to another folder is a new plan on the local service and does not keep the choice.
