# Changelog — 2026-12-07

## 2.36.0

**PR:** none, committed directly to main

**Bump:** minor

### Summary

An agent now opens a plan page on the person's computer when it publishes a new plan, and when the person asks to see it. The page opens in the Living Plan app when it is installed, else in the installed web app, else in a browser tab.

### Improvements

- The server on this computer returns `opened` (`app`, `web-app`, or `browser`) from `serve_plan` when it opened the page, so the agent can tell the person where to look.
- The account server's instructions and the live-plan skill tell the agent when to open the page: for a new plan and on request, not for each change or on a resume.

### New features

- `live-plan open <url|file>` opens a plan page now and prints where it opened. It takes the URL `serve_plan` returned, so an agent on the account MCP server can open the page locally.

### Notes

- No registry restart is needed. `serve` and `review` still open a page only the first time.
