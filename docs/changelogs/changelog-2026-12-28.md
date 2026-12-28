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
