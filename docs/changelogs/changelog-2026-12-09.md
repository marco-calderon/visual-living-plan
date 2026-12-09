# Changelog — 2026-12-09

## 2.36.1

**PR:** none, committed directly to main

**Bump:** patch

### Summary

A fresh `bunx visual-living-plan` of 2.36.0 failed with "Cannot find module '@mdx-js/mdx'". The CLI imports packages that were devDependencies. 2.36.1 moves them to dependencies.

### Fixes

- Move 10 run-time packages from devDependencies to dependencies: `@mdx-js/mdx`, `mdast-util-from-markdown`, `mdast-util-mdx`, `mdast-util-gfm-table`, `mdast-util-gfm-task-list-item`, `micromark-extension-mdxjs`, `micromark-extension-gfm-table`, `micromark-extension-gfm-task-list-item`, `estree-util-value-to-estree`, `@yusufceng1z/ding`.

### Improvements

- New `npm run check:packed` (`scripts/check-packed-cli.mjs`): packs the CLI, installs the tarball with `--omit=dev`, and runs `--version` and `check` on an example plan. It runs in the Tests workflow (Packed CLI job) and before `npm publish`.
- The live-plan skill, the MCP server instructions, and `docs/agent-guidelines.md` tell the agent how to open the page when the CLI has no `open` command: `bunx visual-living-plan@latest open`, else the macOS `living-plan://` link, else a browser tab.

### Notes

- Run `live-plan skills install` to update your installed copy of the skill.
