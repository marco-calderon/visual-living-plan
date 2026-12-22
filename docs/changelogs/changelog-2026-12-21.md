# Changelog — 2026-12-21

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
