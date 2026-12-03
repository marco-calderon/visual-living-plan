# Changelog — 2026-12-02

## 2.33.0

**PR:** [#206](https://github.com/marco-calderon/visual-living-plan/pull/206)

**Bump:** minor

### Summary

The plan service on this machine is now also an MCP server. An agent that speaks MCP drives a plan with six tool calls instead of shell commands, and signs in with OAuth the first time: a Living Plan page opens in the browser and you choose Allow.

### New features

- MCP server at `http://127.0.0.1:9477/mcp`, for MCP 2026-07-28 clients and the 2025 revisions. Six tools match the six commands: `check_plan`, `serve_plan`, `wait_for_events`, `set_mode`, `reply_to_comment`, and `close_plan`. Each takes the plan file's path and at most a few other arguments.
- `wait_for_events` waits in one call until the person answers, comments, or gives a verdict, for up to 5 minutes by default. There is no background listener to start again. While it waits, the page shows the agent connected.
- OAuth sign-in for the MCP server: the agent registers itself, a consent page asks you to Allow or Deny, and the agent keeps a token it renews by itself for 30 days. Only a browser on this computer can allow an agent.
- `live-plan mcp` prints the MCP server URL, the line to add it to Claude Code, and the agents signed in. `live-plan mcp revoke` signs every agent out, or one by its client id.

### Notes

The CLI is unchanged and still drives hosted (`--cloud`) plans; the MCP server covers plans on this machine's service. The service has to be running before an agent connects. Any `live-plan` command or the desktop app starts it. Signed-in agents are kept in `~/.config/living-plan/mcp-oauth.sqlite` and survive a restart. `SHELL_CACHE_VERSION` moves to 2.33.0. The service restarts by itself on the version change, as on every release.
