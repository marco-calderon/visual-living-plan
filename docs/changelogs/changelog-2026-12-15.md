# Changelog — 2026-12-15

## 2.38.2

**PR:** [#217](https://github.com/marco-calderon/visual-living-plan/pull/217)

**Bump:** patch

### Summary

The hosted dashboard no longer burns through the D1 free tier. Each refresh now reads a few rows per plan of your own account instead of every saved version on the host, and it refreshes once a minute only while you are using it.

### Bugs fixed

- The hosted dashboard refreshes every 4 seconds, and each refresh scanned the whole `plan_versions` table to find each plan's latest version. D1 bills every scanned row, so one open dashboard tab could pass the free plan's 5 million rows read per day. The latest version is now looked up per plan through the `(plan_id, seq)` index.

- A plan whose dashboard backfill fails (its saved version or progress could not be read) is retried after an hour instead of on every refresh.

### Improvements

- The hosted dashboard refreshes once a minute instead of every 4 seconds, and only while its window has focus and was used in the last 5 minutes. It reads nothing in the background, and coming back refreshes once when the rows are a minute old. The Refresh button still reads at once.

### Notes

No migration or registry restart needed.
