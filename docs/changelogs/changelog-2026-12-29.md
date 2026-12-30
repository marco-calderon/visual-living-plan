# Changelog — 2026-12-29

## 2.61.0

**PR:** [#256](https://github.com/marco-calderon/visual-living-plan/pull/256)

**Bump:** minor

### Summary

The dashboard moves between General and Detailed with a short zoom.

### New features

- When you change the view, the old view fades out and the new view grows into place. The view buttons stay where they are, and the black mark slides to the chosen one.

### Notes

With reduced motion set on your device, or in a browser without view transitions, the view changes at once. Local plans need the service to run this version.

## 2.62.0

**PR:** [#257](https://github.com/marco-calderon/visual-living-plan/pull/257)

**Bump:** minor

### Summary

You can filter the dashboard by day, week, and month, in General and in Detailed.

### New features

- A button beside the view buttons shows All, Today, This week, or This month, and its menu says how many plans each has. General, Detailed, and the activity numbers use the same choice, and your device keeps it.

### Improvements

- The activity numbers have no period buttons of their own anymore. They follow the new filter and count the plans on the page. On the local service, a plan that ran several times now counts once.

### Notes

A plan is in a period when you or an agent last used it then. A plan that waits for your answer is hidden too when it was last used earlier: choose All to see it. Search finds plans of every period. Local plans need the service to run this version.

## 2.62.1

**PR:** [#258](https://github.com/marco-calderon/visual-living-plan/pull/258)

**Bump:** patch

### Summary

On a phone, the Detailed view and the Workflow tab scroll on after a swipe.

### Bugs fixed

- A swipe on the Detailed view of the dashboard, or on the diagram in the Workflow tab, stopped at once when the finger lifted. Now the diagram moves on and slows down, as the rest of the page does. Touch it to stop it.

### Notes

Local plans need the service to run this version.

## 2.63.0

**PR:** [#259](https://github.com/marco-calderon/visual-living-plan/pull/259)

**Bump:** minor

### Summary

The dashboard's filter menu also has your projects.

### New features

- Choose one or more projects in the filter menu, together with a period. General, Detailed, and the activity numbers show only those plans, and your device keeps the choice. The filter button names the project, or shows how many are chosen.

### Notes

Search still finds plans of every project. Local plans need the service to run this version.

## 2.63.1

**PR:** [#260](https://github.com/marco-calderon/visual-living-plan/pull/260)

**Bump:** patch

### Summary

The dashboard's filter menu and the comment popover stay as they are while they close.

### Bugs fixed

- The dashboard's filter menu moved to the right for a moment when it closed on a wide window. Now it fades out in its place.
- The comment popover on a plan lost its title and its comments, and became shorter, while it faded out. Now it keeps them until it is gone.

### Notes

Local plans need the service to run this version.

## 2.64.0

**PR:** [#261](https://github.com/marco-calderon/visual-living-plan/pull/261)

**Bump:** minor

### Summary

Each project can have its own color and icon.

### New features

- Choose from 7 colors and 126 icons for each project. Click or tap the icon beside the project's name, or use *Edit project* in its menu. A new project can have them from the start. The icon shows in General, Detailed, the filter, and the project lists.

### Improvements

- *Rename project* is now *Edit project*, because it also changes the color and the icon.

### Notes

A project has a gray folder until you choose. Local plans need the service to run this version.

## 2.65.0

**PR:** [#262](https://github.com/marco-calderon/visual-living-plan/pull/262)

**Bump:** minor

### Summary

The dashboard starts with the plans of today.

### Improvements

- When you did not choose a period, the filter shows Today, not All. A period that you choose stays on your device, All too.
- A project that you make shows at once, also when the filter is on a period.

### Notes

If you had chosen All before this version, choose it one more time. An older plan that waits for your answer is hidden while the filter is on Today. Local plans need the service to run this version.
