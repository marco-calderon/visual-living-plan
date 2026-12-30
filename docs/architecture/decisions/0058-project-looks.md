# ADR 0058: Each project has a color and an icon

- Status: Accepted
- Date: 2026-12-29
- Extends: [ADR 0050](0050-manage-projects.md)

## Context

Every project looked the same on the dashboard. Marco asked for a color and an icon for each project, with a picker (PLAN-36). He chose the look, the set, the default, and the places to edit.

## Decision

- **A light tile with a colored icon** before the project's name, in General, Detailed, the filter, *Manage projects*, and *Move to project*.
- **A fixed set:** 7 colors and 126 Lucide icons in 9 groups, with a search. The names are in `src/projectLook.ts`, and each name has its drawing in `client/dashboard/projectIcons.ts`. The colors are names too, so each theme has its own values.
- **A gray folder is the default.** It is not saved: a project with no saved look has it.
- **Two places to edit.** *Edit project* and *New project* have the picker, and save with the name. The tile in a section's head opens the same picker, and saves each choice at once.
- **Still no projects table.** The looks are in `user_settings.meta.projectLooks`, by the project's name in small letters. The hosted app writes only the keys that changed.
- **A look follows its project.** A rename keeps it. In a merge, the other project keeps its own look. A removal drops it.
- **One endpoint.** `PUT …/projects` takes `look` with or without a new name. Both servers refuse a color or an icon outside the set.

## Consequences

- The looks come with the plans, in `/api/account/changes` and `/api/progress`, so a page shows them with its first read and saves them on the device.
- An icon that leaves the set in a later version shows the gray folder. Add icons, do not rename them.
- The status colors are close to some of the project colors. The square tile and the round status keep them apart.
