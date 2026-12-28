# ADR 0050: Projects are renamed, merged, and removed on the dashboard

- Status: Accepted
- Date: 2026-12-28

## Context

A project is only a name on a plan ([ADR 0049](0049-plan-projects.md)). A person could not see every project in use, because the dashboard shows the plans of one period. To rename a project they had to move each plan. Agents spelled one project in several ways. Marco approved a list in the options menu, a menu on each section, names for agents, and bottom drawers instead of windows on phones (PLAN-16).

## Decision

- **There is still no projects table.** The list is made from the plans, whatever period the dashboard shows. It has its own request, so the dashboard's poll reads no more D1 rows than before.
- **A rename has two parts.** The plans the project has now get the new name as `projectChoice`, as if the person moved each one. A saved rename, from the old name in small letters to the new one, covers names that agents write later. It never changes a project the person picked.
- **Renames are in `user_settings.meta.projectRenames`.** The hosted app has one row per account. The local service has one row, `local`. Saving other settings leaves them. No migration is needed.
- **The host applies a rename when a version is published**, and stores the result. The local service applies it when it reads a plan.
- **A name that is in use needs a merge.** `PUT /api/account/projects` and `PUT /api/dashboard/projects` answer 409 with the other name until the request says `merge: true`.
- **Removing a project deletes no plan.** Its plans go to "No project". A later plan with that name makes the project again, because an agent's plan must not disappear into "No project" without the person seeing it.
- **Using an old name again ends its rename.** When the person moves a plan to a name they renamed away, that name is a project of its own from then on.
- **Agents see the names.** `list_projects` gives all of them. `plan_format` adds up to 50, and `serve_plan` says once when a plan starts a new project, or names a renamed one.
- **Project dialogs are bottom drawers up to 720px.** The hosted page uses Base UI's Drawer. The local dashboard has no React, so a native dialog gets the same shape from CSS and the swipe from `bottomSheet`. Since 2.54.0 (PLAN-17) this is the rule for every modal: Settings and the Delete question use the same two parts.

## Consequences

- A merge cannot be undone in one step: each plan is moved back on its own.
- After a rename, `project:` in those plans' text no longer decides where they are listed.
- When a rename ends, a hosted plan published after it follows the name in its text again. An open local plan stays where the rename put it.
- The two drawers are two implementations. `test/projectGroupChecks.ts` runs the same checks on both.
