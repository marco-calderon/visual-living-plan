# Changelog — 2026-12-25

## 2.47.0

**PR:** [#234](https://github.com/marco-calderon/visual-living-plan/pull/234)

**Bump:** minor

### Summary

On a phone held upright, the workflow diagram now runs from top to bottom and opens at a size you can read.

### Improvements

- The steps are stacked, and their connections, labels, branches and loops follow. An edge back to an earlier step runs at the left of the stack instead of through the steps.
- A long workflow opens at the running step, with the steps after it below. Fit View shows the whole diagram.
- Turning the phone changes the direction and shows the whole diagram. If you zoomed or moved it, your zoom and the step in the middle stay.
- Desktops and phones held sideways keep the steps from left to right.

### Notes

A desktop window up to 480px wide gets the stacked steps too. No registry restart is needed.

## 2.46.1

**PR:** [#235](https://github.com/marco-calderon/visual-living-plan/pull/235)

**Bump:** patch

### Summary

Opening a plan you cannot see on the hosted app now says why, instead of failing with a server error.

### Bugs fixed

- Another account's plan, or a saved version of it, answers 403 with a page that says the plan belongs to another account. It answered 500 before, and a saved version sent you to the login page.
- A plan that does not exist, a plan missing from storage, and a version that is not saved answer 404 with a page that says so.
- A plan page opened from inside the hosted app, without a page load, gets its data. The Worker answered those requests with "Not found".
- A saved version that cannot be read because of a fault answers 500 and is logged, instead of reading as not saved.

### Notes

No migration. No registry restart needed.

## 2.46.0

**PR:** [#233](https://github.com/marco-calderon/visual-living-plan/pull/233)

**Bump:** minor

### Summary

A click anywhere on a dashboard row opens the plan, and an open row shows its actions as icons instead of words.

### Improvements

- The whole row opens the plan, its open part included. Only the chevron expands or collapses it, and Versions and Delete keep their own actions. A finished plan has no page, so its row opens nothing.
- A press on a row that only closes an open menu or popover does not open the plan.
- Open plan is an arrow, Versions is a clock with a chevron, and Delete is a red bin at the far end. This is the same on both dashboards, though the local one has no Versions.
- Each icon keeps its name for screen readers and shows it on hover.

### Notes

Text in an open plan's row can't be selected with the mouse any more, because the row is a link.

No registry restart is needed.

## 2.45.0

**PR:** [#232](https://github.com/marco-calderon/visual-living-plan/pull/232)

**Bump:** minor

### Summary

The workflow diagram now fills the window under the title bar, on phones and desktops.

### Improvements

- On the Workflow tab the diagram reaches the window's edges, and the page no longer scrolls behind it. The Plan and Workflow switch floats over it, and the first view keeps the steps clear of the switch.
- The contents list opens from its button at the bottom left while the diagram is showing, at every window width. On the Plan tab it stays beside the plan as before.
- The zoom buttons and the small map sit clear of the page's corner buttons.
- On a hosted plan, Escape closes the open contents list, and the keyboard focus moves into the list and back to its button, as on the local page.

### Notes

No registry restart is needed.

## 2.44.0

**PR:** [#231](https://github.com/marco-calderon/visual-living-plan/pull/231)

**Bump:** minor

### Summary

On the dashboard, a plan's name now opens the plan, the chevron opens the row's details, and the details are a short summary instead of a list of labels.

### Improvements

- Press a plan's name to go straight to the plan. Before, any press on the line only opened its details.
- An open row shows a bar with a part for each phase, then how many phases are done and questions answered. The agent, the start time and the version follow in quiet text. On a phone the open title also takes the place of the question count, which the summary repeats.
- The chevron stays level with the first line of a long title. Before, it moved to the middle.
- The chevron is its own button, 48px wide, so it is easier to tap. It is the only part of the line that opens or closes the details.

### Notes

A finished plan has no page to open, so its name stays plain text. No registry restart is needed.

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
