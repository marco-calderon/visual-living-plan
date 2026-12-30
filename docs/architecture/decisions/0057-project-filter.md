# ADR 0057: Projects in the dashboard's filter

- Status: Accepted
- Date: 2026-12-29
- Extends: [ADR 0056](0056-time-filter.md)

## Context

Marco asked to filter by project in the filter menu (PLAN-34). The menu had only the period.

## Decision

- **The same menu.** The projects are below the periods, with a check and their number of plans in the chosen period. The period counts are those of the chosen projects.
- **Any number of projects.** The menu stays open while they are chosen. No choice, or *All projects*, shows all of them. *No project* is a choice too.
- **A plan must match both** the period and one of the projects. General with its tabs and sections, Detailed, and the activity numbers follow. *Open plans* and *Questions waiting* count every open plan of the chosen projects.
- **The menu offers** the projects with a plan on the page, and those the person made. With fewer than two choices, the projects are not in the menu.
- **The device keeps the choice** in `living-plan-progress`, as project names in small letters. A project renamed on this page stays chosen. When a project is removed here, its plans go to *No project*, and that is chosen in its place. One without plans only leaves the choice. A project made here is added to the chosen ones.
- **A project without plans** was not used in any period, so it shows with All. In the other periods it shows when the person made it since the page opened, or when the account has no plans at all (since 2.65.0, when the filter began to start at Today).

## Consequences

- A chosen project that is gone, or was renamed on another device, leaves the choice at the next read, so it does not hide plans if it comes back. When no chosen project is left, all plans show.
- A plan moved to a project that is not chosen leaves the list. The message after the move names its new project.
- Search still finds plans of every period and project.
