# Changelog — 2026-12-31

## 3.0.0

**PR:** [#265](https://github.com/marco-calderon/visual-living-plan/pull/265)

**Bump:** major

### Summary

Agents use Living Plan through its MCP server only, on this computer or on your account. The `live-plan` command and the npm package are gone.

### New features

- In the Mac app, Settings, then Agents, lists the agents signed in on this computer and signs one out.
- Settings, then Agents, also turns local network sharing on or off and shows its link.

### Improvements

- Setup in the Mac app has three steps. The command line step is gone.
- After an update, the Mac app also restarts an older plan service, so local plans get the new version at once.
- The instructions for agents are shorter, because there is one way to connect.

### Notes

This change breaks agents that run `live-plan` or `bunx visual-living-plan`: connect them to the MCP server from Settings, then Agents. The local server needs the Mac app. On Linux and Windows, use the server on your account. The Mac app deletes the `live-plan` launcher that its setup wrote. A version that npm installed stays until you run `npm uninstall -g visual-living-plan`, and it gets no more updates. The terminal dashboard, search from an agent, and custom live diagrams have no replacement.
