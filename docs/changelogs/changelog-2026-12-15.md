# Changelog — 2026-12-15

## 2.38.2

**PR:** [#217](https://github.com/marco-calderon/visual-living-plan/pull/217)

**Bump:** patch

### Summary

The hosted dashboard no longer burns through the D1 free tier. Each refresh now reads a few rows per plan of your own account instead of every saved version on the host, and it refreshes every 30 seconds only while its window has focus.

### Bugs fixed

- The hosted dashboard refreshes every 4 seconds, and each refresh scanned the whole `plan_versions` table to find each plan's latest version. D1 bills every scanned row, so one open dashboard tab could pass the free plan's 5 million rows read per day. The latest version is now looked up per plan through the `(plan_id, seq)` index.

### Improvements

- The hosted dashboard refreshes every 30 seconds instead of every 4, and only while its window has focus. It stops when you switch to another window or app and refreshes once when you come back.

### Notes

No migration or registry restart needed.
