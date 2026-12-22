# Changelog — 2026-12-21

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
