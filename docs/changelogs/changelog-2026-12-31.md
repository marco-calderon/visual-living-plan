# Changelog — 2026-12-31

## 3.0.0

**PR:** [#265](https://github.com/marco-calderon/visual-living-plan/pull/265)

**Bump:** major

### Summary

Agents use Living Plan through its MCP server only, on this computer or on your account. The `live-plan` command and the npm package are gone.

### New features

- The local dashboard has an Agents page. It shows how to connect an agent, lists the agents signed in on this computer, and signs one out.
- The same page turns local network sharing on or off and shows its link. A local plan's Settings has these sections too.

- Agents can draw a custom live diagram over the plan's workflow, and start or stop a run by hand, with the new `update_run` tool.
- The Mac app has a Logs page, which you open from Agents. It shows errors, warnings, and notes from this computer, by day and level.

### Improvements

- Setup in the Mac app has three steps. The command line step is gone.
- After an update, the Mac app also restarts an older plan service, so local plans get the new version at once.
- The instructions for agents are shorter, because there is one way to connect.

### Fixes

- The filter menu of the dashboard keeps its width while it closes. It moved a few pixels when the chosen period had fewer plans, for example on the first day of a month.

### Notes

This change breaks agents that run `live-plan` or `bunx visual-living-plan`: connect them to the MCP server from **Agents** on the local dashboard, or Settings, then Agents, on your account. The local server needs the Mac app. On Linux and Windows, use the server on your account. The Mac app deletes the `live-plan` launcher that its setup wrote. A version that npm installed stays until you run `npm uninstall -g visual-living-plan`, and it gets no more updates. The terminal dashboard and search from an agent have no replacement. With local network sharing on, a device must open the sharing link before it can read the service logs.
