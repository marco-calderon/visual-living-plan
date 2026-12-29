# ADR 0052: A Progress page shows the steps of every plan by project

- Status: Accepted. The page is the dashboard since [ADR 0055](0055-one-dashboard.md)
- Date: 2026-12-28

## Context

The dashboard shows a ring and a count for each plan. To see which step a plan is at, a person had to open it and go to its Workflow tab. Marco asked for one page, on a computer and on a phone, with every plan on a line, grouped by project, and a toggle between a general and a detailed view. He chose lines of icons that open a diagram for General, and one canvas for Detailed that is not infinite but ends at its content (PLAN-19).

A diagram needs the plan's source, its answers, and its live run. On the hosted app those are in one Durable Object per plan, and the source is up to megabytes in D1. Reading all of that for every plan on every refresh is too much.

## Decision

- **A small copy of each plan's workflow is saved.** `measureSteps` makes the graph the Workflow tab shows, with labels, states, and links, and cuts it to 120 steps. It is saved in `plans.meta.steps` by the write that saves the progress, so no migration is needed and the page reads one row per plan.
- **The dashboard does not read it.** Its query removes the steps from `meta`, because the dashboard refreshes often and needs only counts.
- **Older plans are measured on first read.** At most 12 for each request, and the page asks again until none is left. A plan that cannot be measured waits an hour, like the dashboard's own backfills.
- **The browser places the steps.** ELK does not run in a Worker. The page uses the Workflow tab's layout, line routing, and step card, with one card size, so nothing is measured in the page. A layout is kept by the shape of its graph, and a new state moves nothing.
- **The canvas is held at its edges.** The page owns the view: `holdView` limits each pan and zoom, so the content's edge comes no further in than the margin, and zooming out stops when everything is in view.
- **One React page for both servers.** The local dashboard has no React, but a diagram needs React Flow, so the local service serves this page as a client entry of its own.
- **Finished plans stay for 30 days.** The page has no period control.

## Consequences

- `plans.meta` grows by some kilobytes for each plan. It is not counted in the account's storage.
- A plan with more than 120 steps is cut on this page. Its own Workflow tab has all of them.
- A change of a layout setting in `client/layoutWorkflow.ts` changes both the Workflow tab and this page.
- The local service measures a plan that another process holds, or that finished before 2.55, from its file. Answers are not in the file, so such a plan can show an answered question as not started.
