# Changelog — 2026-12-21

## 2.38.4

**PR:** [#219](https://github.com/marco-calderon/visual-living-plan/pull/219)

**Bump:** patch

### Summary

The More actions menu on each dashboard plan no longer shows the plan's text version.

### Improvements

- Removed **Plan file** from the row menu on the hosted and local dashboards. The hosted menu keeps Versions and Delete, and the local menu keeps Delete. The markdown is still stored, and its address still works.

### Notes

No migration or registry restart needed.

## 2.39.0

**PR:** [#222](https://github.com/marco-calderon/visual-living-plan/pull/222)

**Bump:** minor

### Summary

Agents have less to manage when they ask for a review: the MCP tool `set_mode` has two modes, and the plan counts the review rounds.

### Improvements

- `set_mode` takes `review` or `watch`, on the account server and on this computer. The `comment` mode is gone from the tool, because a person can comment from watch and from review without the agent switching modes. The Comment button and `live-plan mode comment` work as before.
- Opening review after an iterate verdict moves to the next round by itself. `set_mode` no longer takes `iteration`, and `live-plan mode review` no longer needs `--iteration`, which still sets a round by hand.

### Notes

An agent with an older live-plan skill keeps working: a round number it sends is ignored. A `set_mode` call with `comment` is refused with the two valid modes. Run `bun run skills:install` to refresh a local copy of the skill. Restart the plan service to get the new tool on this computer.
