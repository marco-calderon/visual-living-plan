# Changelog — 2027-01-01

## 3.1.0

**PR:** [#267](https://github.com/marco-calderon/visual-living-plan/pull/267)

**Bump:** minor

### Summary

An app that is connected to your account, such as a phone widget, can show the plans of today and their steps.

### New features

- Both MCP servers have a read-only `list_plans` tool. It returns the plans on the dashboard with their steps, the line under the steps, and the color and icon of each project. Plans that wait for you come first.

### Notes

The server on this computer gets the tool with the next Mac app release. A plan that finished on this computer has no page to open, so its `url` is null there.
