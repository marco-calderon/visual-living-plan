# ADR 0059: Agents use the MCP servers only

- Status: Accepted
- Date: 2026-12-31
- Changes: [ADR 0015](0015-service-logs.md), [ADR 0035](0035-six-plan-commands.md), [ADR 0019](0019-lan-publishing.md), [ADR 0022](0022-opt-in-cloud-host.md), [ADR 0036](0036-desktop-app.md), [ADR 0038](0038-desktop-setup-and-cloud.md), [ADR 0043](0043-mcp-server.md)

## Context

An agent could drive a plan in two ways: with the `live-plan` command from npm, or with an MCP server. Each change had to work in both, and the instructions for agents had to explain both. The Mac app ships the service, so a person who uses it needs no npm package. Marco decided to remove the command and keep only the MCP servers, local and cloud (PLAN-40).

## Decision

- **No public command.** The `live-plan` and `visual-living-plan` commands and the terminal dashboard are gone. `package.json` is private and has no `bin`, and no release publishes to npm. The published versions stay on npm.
- **Two MCP servers.** The service on this computer answers at `http://127.0.0.1:9477/mcp`, and the hosted app at `/mcp` for an account. The tools are the same.
- **The Mac app runs the local service.** `src/cli.ts` stays as its private entry: it finds or starts the service, runs it, restarts it for network sharing, and answers the app's setup. It is not on the PATH. On Linux and Windows, use the hosted server.
- **An app update updates the service.** The app replaces a running service that is older than itself, and keeps a newer one. Before, it kept any version, because an agent's command could have started it, and the next command replaced an old one. Now nothing else would.
- **Settings has what only the command could do.** On the local service, the Agents page (`/agents`) and a plan's Settings show how to connect an agent, list the signed-in agents, sign one out, and turn local network sharing on or off. The routes are `/api/settings/agents` and `/api/settings/lan` (`src/localSettingsRoutes.ts`). They answer only a request from this computer, so a phone on the network cannot use them.
- **`update_run` draws a custom live diagram.** It is on both servers (`src/mcp/runTool.ts`) and also starts or stops a run by hand, which only the command could do. It calls the same execution routes.
- **The Logs page shows the service logs.** `/logs` on the local service lists one day's errors, warnings, and notes, by level. The Agents page and a plan's Settings link to it. It answers only this computer.
- **The app deletes its old launchers.** Setup could write a `live-plan` launcher before. The app deletes the ones with its mark, and leaves a command that npm installed.
- **An agent opens a page with the system.** The hosted server's instructions use `living-plan://` links on macOS and the system's `open`, `xdg-open`, or `explorer`.

## Consequences

- Search from an agent and the accent command have no replacement. The dashboards still search, and Settings still sets the accent.
- An agent without MCP cannot drive a plan.
- An npm version that is already installed still works with the hosted app. The Worker keeps the agent stream, the upload routes, and `/cli-token` for it.
- The Worker and the local service still share one set of plan routes, so the other MCP tools did not change.
