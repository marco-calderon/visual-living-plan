# Changelog — 2026-12-25

## 2.44.0

**PR:** [#232](https://github.com/marco-calderon/visual-living-plan/pull/232)

**Bump:** minor

### Summary

The workflow diagram now fills the window under the title bar, on phones and desktops.

### Improvements

- On the Workflow tab the diagram reaches the window's edges, and the page no longer scrolls behind it. The Plan and Workflow switch floats over it, and the first view keeps the steps clear of the switch.
- The contents list opens from its button at the bottom left while the diagram is showing, at every window width. On the Plan tab it stays beside the plan as before.
- The zoom buttons and the small map sit above the page's corner buttons.

### Notes

No registry restart is needed.

## 2.43.3

**PR:** [#230](https://github.com/marco-calderon/visual-living-plan/pull/230)

**Bump:** patch

### Summary

After going back to a plan page in Safari, every change you make is sent. Before, only the first one was.

### Bugs fixed

- A page you return to with the Back button opens its storage on this device again. Comments, answers, mode changes and reviews made there are sent once, or kept and sent when the network returns. This also holds for a page you left while it was still loading.
- A change that could not be sent, and that this device could not keep, now says so. Before, a second tab without a network showed it as waiting to be sent, and it was lost.

### Notes

No registry restart is needed.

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
