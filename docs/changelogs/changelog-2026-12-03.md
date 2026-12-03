# Changelog — 2026-12-03

## 2.34.1

**PR:** [#208](https://github.com/marco-calderon/visual-living-plan/pull/208)

**Bump:** patch

### Summary

Agents now drive Living Plan through the MCP server first. The live-plan skill leads with the MCP tools, and the server teaches an agent the plan format itself, so a Claude connector or a cloud agent can write plans without the skill installed.

### Improvements

- New `plan_format` tool on the account server and the server on this computer. It returns the plan format, every component, and an example plan. Both servers now tell an agent to call it first.
- The live-plan skill leads with the MCP tools: connecting, the loop, answering comments, and resuming are all tool calls. An agent on the account server no longer runs `account login` or `serve --cloud`. When the tools are missing, the skill shows the person how to add the server to their agent.
- The command line moves to the end of the skill, for agents without MCP and for `search`, custom live diagrams, and the accent color.

## 2.34.0

**PR:** [#207](https://github.com/marco-calderon/visual-living-plan/pull/207)

**Bump:** minor

### Summary

Living Plan is now an MCP server on your account, at `https://plan.logspace.qzz.io/mcp`, so Claude's connectors and agents running in the cloud can drive plans with tool calls. Settings has a new Agents section that puts the MCP server first, with steps for each agent, and the command line second.

### New features

- Hosted MCP server at `/mcp` on the Living Plan site. Add it to an agent once and choose Allow on the page that opens; if you are signed out, you sign in or sign up first. Plans go to your account, like `serve --cloud`.
- The same six tools as the local server. `check_plan` and `serve_plan` take the plan's text, and the other tools take the plan id `serve_plan` returns. `serve_plan` with an id updates the page, and `wait_for_events` brings back your edits to the plan as `edit` events.
- Settings, then Agents: the server URL, steps for Claude, Claude Code, Codex, Cursor (with an Add to Cursor button), VS Code, Gemini CLI, Windsurf, and any other MCP client, and the agents signed in to your account, each with Sign out.
- The local plan page's Settings tab has an Agents section with the same steps for the server on this computer.

### Improvements

- `live-plan mcp` prints your account's MCP server first when the terminal is signed in, then the local one. `--json` adds `cloudUrl`.
- The live-plan skill and agent guidelines describe the MCP tools as the first way to drive a plan, with the CLI for agents without MCP.

### Notes

The hosted server needs no migration: its tables are created in D1 the first time an agent registers. An agent can reach only plans on the account that allowed it. `SHELL_CACHE_VERSION` moves to 2.34.0.
