# Changelog — 2026-12-28

## 2.53.0

**PR:** [#243](https://github.com/marco-calderon/visual-living-plan/pull/243)

**Bump:** minor

### Summary

On a phone, Settings and the question before you delete a plan open as drawers at the bottom of the screen. On a computer they stay windows.

### Improvements

- Settings on a phone has a handle, and a swipe down closes it. A long section scrolls first.
- *Delete this plan?* is a drawer on a phone, on the local and the hosted dashboard. It stays open while the plan is being deleted.
- Settings keep their contents in sight while they close.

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
