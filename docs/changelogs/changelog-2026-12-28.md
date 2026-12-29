# Changelog — 2026-12-28

## 2.52.0

**PR:** [#240](https://github.com/marco-calderon/visual-living-plan/pull/240)

**Bump:** minor

### Summary

You can see every project in use, and rename, merge, or remove one, on the local and the hosted dashboard.

### New features

- *Manage projects* in the options menu lists every project, with how many plans it has and when it was last used. Choose one to rename or remove it.
- Each project section has a menu with *Rename project* and *Remove project*.
- A new name that another project has merges the two. The dialog says so before you confirm.
- Later plans that agents publish with the old name go to the new one. Removing a project deletes no plan: its plans go to *No project*.
- Agents have a new tool, `list_projects`. `plan_format` also gives the names in use, and `serve_plan` says when a plan starts a new project or names a renamed one.

### Improvements

- On a phone, *Move to project* and the new project dialogs are drawers at the bottom of the screen. Swipe down to close one.

### Notes

A merge cannot be undone in one step. Local plans need the service to run this version.

## 2.52.1

**PR:** [#242](https://github.com/marco-calderon/visual-living-plan/pull/242)

**Bump:** patch

### Summary

A hosted plan stays open for changes until you or an agent closes it, however long nobody uses it.

### Bugs fixed

- A hosted plan that nobody used for 6 hours (1 hour on the free tier) refused every answer, comment, and mode change, while the page and the dashboard showed it as open. Plans no longer close on their own, and the ones that did open again the next time you or an agent uses them.
- When the comment button is refused, the page now says why. Before, only a count of failed changes showed in the top bar.
- An agent that publishes to a closed plan is told that the plan is closed, not that you changed it on the page.

### Notes

Plans you or an agent closed stay closed. `GET /api/account/usage` no longer returns `idleMs`. No registry restart is needed for hosted plans.

## 2.53.0

**PR:** [#241](https://github.com/marco-calderon/visual-living-plan/pull/241)

**Bump:** minor

### Summary

You can drag plans between projects, move several plans together, and create a project before a plan uses it. All of it works on a computer and on a phone, on the local and the hosted dashboard.

### New features

- Drag a plan up or down to another project's section. On a phone, hold the plan first.
- *Select plans* in the options menu selects several plans to move together. Move them with the button at the bottom, or drag one of them.
- *New project* in *Manage projects* creates a project with no plans. It stays on the dashboard until you remove it, and agents see its name.

### Improvements

- A message says where the plans went after a move.

### Notes

On a phone, holding a plan's title no longer opens the browser's own menu for links. Local plans need the service to run this version.

## 2.54.0

**PR:** [#243](https://github.com/marco-calderon/visual-living-plan/pull/243)

**Bump:** minor

### Summary

On a phone, Settings and the question before you delete a plan open as drawers at the bottom of the screen. On a computer they stay windows.

### Improvements

- Settings on a phone has a handle, and a swipe down closes it. A long section scrolls first.
- *Delete this plan?* is a drawer on a phone, on the local and the hosted dashboard. It stays open while the plan is being deleted.
- Settings keep their contents in sight while they close.

## 2.55.0

**PR:** [#244](https://github.com/marco-calderon/visual-living-plan/pull/244)

**Bump:** minor

### Summary

A new Progress page shows how far every plan is, by project, on a computer and on a phone, on the local and the hosted app. Open it from the workflow icon at the top of the dashboard.

### New features

- *General* shows each plan's steps as a line of icons: done, at work, waiting for you, stopped, or not started. Open a row to see its diagram, which scrolls sideways.
- *Detailed* shows the diagrams of all plans on one canvas, a frame for each project. The canvas stops at the edges of its content. Buttons at the top go to each project.
- Click a step to open the plan at that step.
- The page remembers the view and the projects you closed. Plans that finished in the last 30 days are on it too.

### Notes

The first time you open the page, plans that nobody changed since this version are read once, so their steps can take some seconds to show. Local plans need the service to run this version.

## 2.55.1

**PR:** [#245](https://github.com/marco-calderon/visual-living-plan/pull/245)

**Bump:** patch

### Summary

The hosted app reads much less from its database on each request.

### Improvements

- Sign-in no longer reads the structure of every table on each request. That was about 73% of the rows the hosted app read in a day.

## 2.56.0

**PR:** [#246](https://github.com/marco-calderon/visual-living-plan/pull/246)

**Bump:** minor

### Summary

The hosted dashboard and Progress page open from the plans saved on your device, and read only the plans that changed.

### Improvements

- One copy of your plans on the device serves both pages. *Today*, *Week*, and *Month* change at once, without a read.
- A refresh brings only the plans that changed since the last one. When nothing changed it reads almost nothing.
- The row of a plan shows when it is in review mode, and a finished plan shows its verdict: *Approved*, *Denied*, or *Iterate requested*.

### Notes

Self-hosted: run `npx wrangler d1 migrations apply living-plan --remote`. Without it the pages work, but each refresh reads every plan. Plans reviewed before this version show no verdict.

## 2.57.0

**PR:** [#247](https://github.com/marco-calderon/visual-living-plan/pull/247)

**Bump:** minor

### Summary

The hosted dashboard and Progress page show each change of a plan by themselves, as it happens.

### New features

- A new plan, a finished step, an answer, a new question, a review, an agent that connects or leaves, a new title or project, and a deleted plan show at once on every open page and device.

### Improvements

- The pages no longer refresh once a minute. While no plan changes, an open page reads nothing for its list.
- A page that was hidden, asleep, or offline gets what it missed when you come back to it.

### Notes

The *Refresh* button stays. Plans on this computer are not changed. Self-hosted: `wrangler deploy` creates the new Durable Object class by itself.

## 2.58.0

**PR:** [#248](https://github.com/marco-calderon/visual-living-plan/pull/248)

**Bump:** minor

### Summary

The dashboard and the Progress page are one page now, on the hosted app and on your computer.

### New features

- The dashboard has two views. *General* shows each plan's steps as a line of icons, by project. *Detailed* shows all the diagrams on one canvas.
- Open a row to see the plan's diagram, with its details and actions under it: *Open plan*, *Versions*, *Move to project*, and *Delete*.

### Improvements

- Finished plans stay in the list for 30 days. *Today*, *Week*, and *Month* change only the activity numbers.
- On a phone the search field opens from a button, so more plans fit on the screen.
- Search, projects, drag and drop, and *Select plans* work as before.

### Notes

The choices *Active*, *Idle*, *Executed*, and *Interrupted* are gone from the options menu. The tabs stay. The old address `/progress` opens the dashboard. Local plans need the service to run this version.

## 2.59.0

**PR:** [#249](https://github.com/marco-calderon/visual-living-plan/pull/249)

**Bump:** minor

### Summary

On a phone, the bars leave the screen while you scroll down, so more of the page shows. Scroll up a little and they come back.

### Improvements

- The title bar does this on every page. On a plan page, *Plan* and *Workflow* and the buttons at the bottom (contents, *Messages*, *Comment*, *Approve*, *Deny*) do it too.
- At the end of a plan the buttons at the bottom show again, so you can answer without scrolling up.
- The bars stay while a menu or the contents is open. Computers are not changed.

### Notes

No registry restart needed for hosted plans. Local plans need the service to run this version.

## 2.59.1

**PR:** [#251](https://github.com/marco-calderon/visual-living-plan/pull/251)

**Bump:** patch

### Summary

On a phone, the buttons at the bottom of a plan come back when you close *Messages*.

### Bugs fixed

- When you scrolled the plan behind the *Messages* sheet and then dragged the sheet closed, the buttons at the bottom stayed hidden until you scrolled up.
- The same buttons stayed hidden when the plan got shorter while you were near its end.

### Notes

No registry restart needed for hosted plans. Local plans need the service to run this version.

## 2.60.0

**PR:** [#250](https://github.com/marco-calderon/visual-living-plan/pull/250)

**Bump:** minor

### Summary

The *Messages* button on a plan page is now a round button with a chat icon, at the right over *Comment* and *Approve*.

### Improvements

- A new reply changes the button to a blue *New reply* button. On a phone it had only a dot before.
- While the agent works on your message, a ring turns around the button.
- On a phone, the row at the bottom has one button less. The *Messages* button hides and comes back with that row.
- On the *Workflow* tab the small map moves, so the button does not cover it.
- The comment box of a plan part stays clear of the button.

### Notes

The number of messages is no longer on the button. A screen reader still says it. No registry restart needed for hosted plans. Local plans need the service to run this version.

## 2.60.3

**PR:** [#253](https://github.com/marco-calderon/visual-living-plan/pull/253)

**Bump:** patch

### Summary

On the dashboard, the *General* and *Detailed* buttons stay at the same position when you change the view, and the buttons over the list are icons.

### Bugs fixed

- *General* and *Detailed* no longer jump to another place when you change the view, on a computer and on a phone.

### Improvements

- *General* and *Detailed* are icons. Point at one to see its name.
- *All*, *Waiting*, *Working*, and *Finished* are icons with their counts, in the shapes and colors of the status icons in the rows.
- In *Detailed* on a computer, the buttons for the projects are in one line with the view buttons, at the left.

### Notes

No registry restart needed for hosted plans. Local plans need the service to run this version.

## 2.60.4

**PR:** [#252](https://github.com/marco-calderon/visual-living-plan/pull/252)

**Bump:** patch

### Summary

The dashboard asks only for changed plans, also when the browser stops keeping its saved copy.

### Bugs fixed

- After the app came back from the background on a phone, the dashboard could load the full plan list on every read. The open page now keeps its own copy too, so it continues to ask only for changes.

### Notes

No registry restart needed. Hosted plans only.

## 2.60.5

**PR:** [#254](https://github.com/marco-calderon/visual-living-plan/pull/254)

**Bump:** patch

### Summary

Plans and projects on the dashboard move to their new place, so you can see where they go.

### Bugs fixed

- A plan that you drop on another project glides there from your pointer, and the other plans move with it. Before, it appeared there with no movement, and only after the host answered.

### Improvements

- A project opens and closes with a movement. Click again midway to turn it around.
- With reduced motion set on your device, the rows do not move.

### Notes

If a move fails, the plan goes back and a message says so. Local plans need the service to run this version.

## 2.60.6

**PR:** [#255](https://github.com/marco-calderon/visual-living-plan/pull/255)

**Bump:** patch

### Summary

*Log out* removes your saved plans and account from the browser, also when only one tab is open.

### Bugs fixed

- After *Log out* with one tab open, the plan titles and the account stayed in the browser's storage. The page now waits for up to 3 seconds until they are removed, and then opens the login page.
- *Back* after *Log out* showed the last plan again and saved it in the browser again. It now opens the login page.

### Notes

No registry restart needed. Hosted plans only.
