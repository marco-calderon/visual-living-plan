# Changelog — 2026-12-22

## 2.41.0

**PR:** [#224](https://github.com/marco-calderon/visual-living-plan/pull/224)

**Bump:** minor

### Summary

Plan and Workflow have their own rounded, blurred bar at the top of a plan, and Workflow always opens at its top.

### Bugs fixed

- Opening Workflow after scrolling the plan kept the scroll position, so the workflow was out of view above. Workflow now opens at its top, and going back to Plan returns to where you were reading.

### New features

- A floating bar under the title bar switches between **Plan** and **Workflow**, with labels, and stays in view as the page scrolls. It replaces the two icon buttons in the title bar, which leaves more room for the plan's title on a phone. On the local page, Settings stays in the title bar.

### Notes

No migration needed. Restart the local service to get the new bar on local plans.
