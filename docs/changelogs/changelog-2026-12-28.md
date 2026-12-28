# Changelog — 2026-12-28

## 2.52.0

**PR:** [#PRNUM](https://github.com/marco-calderon/visual-living-plan/pull/PRNUM)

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
