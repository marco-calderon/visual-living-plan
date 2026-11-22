# Changelog — 2026-11-22

## 2.32.3

**PR:** to be linked when the pull request opens

**Bump:** patch

### Summary

The CLI on npm runs again. `npx --yes visual-living-plan` and `npm i -g visual-living-plan` installed 2.32.1 without the modules it reads plans with, so every command stopped at once with `Cannot find module '@mdx-js/mdx'`. This version installs them, and every pull request and release now checks the package before it can be published.

### Bugs fixed

- Every command of the CLI installed from npm failed on start with `Cannot find module '@mdx-js/mdx'`. The CLI reads plans with `@mdx-js/mdx` and eight markdown packages that were only devDependencies, so npm did not install them for users. They are dependencies now: `@mdx-js/mdx`, `estree-util-value-to-estree`, `mdast-util-from-markdown`, `mdast-util-mdx`, `mdast-util-gfm-table`, `mdast-util-gfm-task-list-item`, `micromark-extension-mdxjs`, `micromark-extension-gfm-table`, and `micromark-extension-gfm-task-list-item`.

### Improvements

- A new **Package** check runs on every pull request and before every npm publish. It packs the CLI, installs the tarball with its runtime dependencies alone, as `npx` does, and runs `live-plan --version` and `live-plan check` on the example plan. A package that would not run from npm now fails this check instead of reaching the registry.

### Notes

2.32.1 was the first version published to npm by the release workflow, through npm trusted publishing. It does not run; install this version or later. The desktop app ships its own copy of the CLI and was not affected. `SHELL_CACHE_VERSION` moves to 2.32.3. No registry restart needed.
