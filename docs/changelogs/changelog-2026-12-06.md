# Changelog — 2026-12-06

## 2.35.0

**PR:** [#209](https://github.com/marco-calderon/visual-living-plan/pull/209)

**Bump:** minor

### Summary

`wait_for_events` no longer has to block the agent. An MCP client that supports MCP 2026-07-28 tasks (the `io.modelcontextprotocol/tasks` extension) gets a task back at once and polls it, so the agent can keep working while the person reads the plan. Other clients work as before.

### New features

- `wait_for_events` on the account server and the server on this computer returns an MCP task to a client that declares the tasks extension. The client polls `tasks/get` for the same `{ events, mode, timedOut }` result a blocking call returns, and can stop the wait with `tasks/cancel`.
- Both servers list the tasks extension in `server/discover` and answer `tasks/get`, `tasks/update`, and `tasks/cancel`. A task belongs to the agent (this computer) or the account (account server) that started it.

### Notes

- Clients on MCP 2025-11-25, or on 2026-07-28 without the extension, keep the blocking call with progress notifications.
- Submissions are marked received when a task hands them over. A task no one polls leaves them queued for the next wait.
- On the account server, a waiting task does not show the agent as connected on the page. The task table in D1 is created the first time it is used; no migration or registry restart is needed.
- See [ADR 0045](../architecture/decisions/0045-mcp-tasks-for-wait.md).
