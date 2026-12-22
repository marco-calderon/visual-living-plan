# Changelog — 2026-12-22

## 2.40.0

**PR:** [#223](https://github.com/marco-calderon/visual-living-plan/pull/223)

**Bump:** minor

### Summary

The MCP servers have six tools instead of seven, and an agent can no longer publish a broken plan or give a comment two conflicting answers.

### Improvements

- `serve_plan` checks the plan before it publishes. A plan with an error is refused with what to fix, and nothing is published. On the account server, a page already served keeps its last good version. Before, the broken plan was published and the error came back with the URL.
- `check_plan` is gone from the MCP tools, since `serve_plan` does its work. An agent on the account server sends the plan once instead of twice. The `live-plan check` command stays.
- `reply_to_comment` takes `outcome` `open` to reply and leave the comment open. It replaces `keep_open`, which could contradict `outcome`. The command line keeps `--keep-open`.

### Notes

An agent with an older live-plan skill gets an error when it calls `check_plan` or sends `keep_open`; no comment is closed by mistake. Run `bun run skills:install` to refresh a local copy of the skill, and start a new agent session to load the new tools. Restart the plan service to get them on this computer.
