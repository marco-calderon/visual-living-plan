# Changelog — 2026-12-24

## 2.42.1

**PR:** [#226](https://github.com/marco-calderon/visual-living-plan/pull/226)

**Bump:** patch

### Summary

The hosted app records why a server error happened, so it can be found and fixed. Pages and agents get the same answers as before.

### Improvements

- An unexpected error in the hosted app, a plan, or an MCP tool now writes one error log with its stack trace. Expected answers, such as a plan that is not found or a sign-in that is refused, do not.
- Logs leave out any error message that could quote a plan, a comment, or an email address.
- Cloudflare Issues is on for the hosted app, which groups repeated failures.

### Notes

No migration needed. The local service and the Mac app are unchanged.

## 2.42.0

**PR:** [#225](https://github.com/marco-calderon/visual-living-plan/pull/225)

**Bump:** minor

### Summary

The dashboard is now one short list. Plans that wait on you come first, and a press on a plan opens its details in place.

### Improvements

- Each plan is one line: a progress ring, the title, its waiting questions, its phases, and when it was last used. Status, agent, answers, start time, folder, branch, and plan file are in the open row.
- The three summary cards are gone. The day, week, and month numbers moved to **Activity** in the title bar.
- Tabs show **All**, **Waiting**, **Working**, and **Finished** with counts. The other statuses and the search options share one button beside the search field.
- Open plan, Versions, and Delete are in the open row instead of behind a "…" menu. Delete still asks first.
- Buttons and rows are at least 44px high, and the search field no longer makes an iPhone zoom in.

### Notes

No migration needed. Restart the local service to get the new list on the local dashboard.
