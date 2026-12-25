# Changelog — 2026-12-25

## 2.43.1

**PR:** [#228](https://github.com/marco-calderon/visual-living-plan/pull/228)

**Bump:** patch

### Summary

A plan with an unnamed chart opens again. Before, the page showed no plan text at all.

### Bugs fixed

- A `<BarChart>` or `<LineChart>` without `ariaLabel` no longer takes the whole plan off the page. The chart is drawn, and a screen reader hears its `title`, or "Bar chart" or "Line chart".

### Notes

Plans need no change. No registry restart needed.
