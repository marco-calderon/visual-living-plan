# Changelog — 2026-12-25

## 2.43.2

**PR:** [#229](https://github.com/marco-calderon/visual-living-plan/pull/229)

**Bump:** patch

### Summary

Coming back to a page with the Back button in Safari no longer causes a hidden browser error.

### Bugs fixed

- Safari takes away a page's lock on unsent changes when you leave the page, and says so when you come back. The app now expects this instead of failing with an unhandled `DOMException`, and the page takes the lock again, so two tabs do not send the same change.

### Improvements

- A browser error report with an unrecognized message now keeps the kind of error, such as `AbortError`, from a fixed list. The message itself is still removed.

### Notes

No registry restart is needed.

## 2.43.1

**PR:** [#228](https://github.com/marco-calderon/visual-living-plan/pull/228)

**Bump:** patch

### Summary

A plan with an unnamed chart opens again. Before, the page showed no plan text at all.

### Bugs fixed

- A `<BarChart>` or `<LineChart>` without `ariaLabel` no longer takes the whole plan off the page. The chart is drawn, and a screen reader hears its `title`, or "Bar chart" or "Line chart".

### Notes

Plans need no change. No registry restart needed.
