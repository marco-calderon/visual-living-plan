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
