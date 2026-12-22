# Changelog — 2026-12-21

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

## 2.38.6

**PR:** [#221](https://github.com/marco-calderon/visual-living-plan/pull/221)

**Bump:** patch

### Summary

The top bar shows your account as your initials in a colored circle instead of your name or email.

### Improvements

- The account button on the dashboard, account, and plan pages is now a circle with your initials, at every screen width. Its color is generated from your name, so it is the same on every page and device. Before, only plan pages on a phone showed initials.
- The account menu starts with your name, or your email when the account has no name.

### Notes

No migration or registry restart needed.

## 2.38.5

**PR:** [#220](https://github.com/marco-calderon/visual-living-plan/pull/220)

**Bump:** patch

### Summary

The dashboard counts for today, this week, and this month now cover only the plans used in that period, in your own time zone.

### Bugs fixed

- A plan nobody closed counted in every period for as long as it stayed open, so Today, This week, and This month showed nearly the same high number. An open plan now counts in a period only if it was started, published, answered, or held by an agent in it.
- The hosted dashboard cut days, weeks, and months at midnight UTC. It now uses the time zone of the device showing the page.
- **Open now** counts every open plan and waiting question, whichever period is selected.

### Improvements

- Plans still open from before the period stay in the table under **Open from earlier**, so you can open or delete them. The terminal dashboard lists them last.

### Notes

No migration needed. Restart the local service to get the new counts on the local dashboard.

## 2.38.4

**PR:** [#219](https://github.com/marco-calderon/visual-living-plan/pull/219)

**Bump:** patch

### Summary

The More actions menu on each dashboard plan no longer shows the plan's text version.

### Improvements

- Removed **Plan file** from the row menu on the hosted and local dashboards. The hosted menu keeps Versions and Delete, and the local menu keeps Delete. The markdown is still stored, and its address still works.

### Notes

No migration or registry restart needed.
