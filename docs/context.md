# Project context

Read this before changing Visual Living Plan. It is the map for a new session. The current shape of the running system is [docs/architecture/README.md](architecture/README.md). Why it is shaped that way is [docs/architecture/decisions/README.md](architecture/decisions/README.md).

## What this is

An agent writes one `.plan.md` file. A person opens a local URL to see status and answer choices, forms, questions, approvals, and reviews. The agent hears those submissions on an event stream.

The package name is `visual-living-plan`. The commands `live-plan` and `visual-living-plan` are the same program. Agents in other repos invoke the published CLI with `npx --yes visual-living-plan`. Do not point them at this repo's `npm run` scripts. Those scripts are for developing this repository.

Authoring rules for agents who *use* the tool live in [docs/agent-guidelines.md](agent-guidelines.md) and [skills/live-plan/SKILL.md](../skills/live-plan/SKILL.md). Block schemas live in [skills/live-plan/primitives.md](../skills/live-plan/primitives.md). This file is for agents who *change* the tool.

## How a plan is hosted

One service per machine, default `127.0.0.1:9477`, hosts every plan. `serve` registers the file, prints its URL, and returns. On loopback it prints `http://127.0.0.1:9477/plans/<id>/`. The page and the service stay up. `events` is the one listener, started again for each batch of submissions; `serve --listen` does the same once. Every plan command names the plan by its file, or by `--url`. `wait` blocks on one id. A client of another plan does not see the event. The service is a detached process and keeps running when a CLI client disconnects. `--host` other than loopback is the address a cloud agent shares. `live-plan lan on` is a separate opt-in that publishes the same service on the local network ([ADR 0019](architecture/decisions/0019-lan-publishing.md)). Agents keep the loopback URL. The LAN URL is printed only by `lan on` and `lan status`.

`--no-registry` is the exception: one private server for one plan. Keep that path working.

The service and the private server are Elysia apps. Route handlers live in `src/registryService.ts`, `src/server.ts`, and `src/planRoutes.ts`, and `src/httpServer.ts` binds them with Bun. Put plan behavior on the session in `src/planSession.ts`. Put "all plans on this machine" behavior on `src/planHost.ts` and `src/registryService.ts`.

## Layout

| Path | What it is |
|---|---|
| `src/cli.ts` | Commands. Prefer the service. Fall back to the private server only for `--no-registry` or when the service cannot start. `tui` is the terminal dashboard |
| `src/planSession.ts` | State for one plan, including both event streams |
| `src/planRoutes.ts` | Elysia routes for that plan |
| `src/planHost.ts` | Session map, registration, idle close, git cache |
| `src/registryService.ts` | The long-lived Elysia app and its routes |
| `src/registryStore.ts` | Local SQLite store. The same tables as D1: `plans` with a `meta` JSON configuration, `plan_events`, `plan_runs`, and `plan_versions`. Finished runs are filtered by `started_at` and `ended_at`. Better Auth tables are created and left empty |
| `src/server.ts` | Private one-plan Elysia app |
| `src/configHome.ts` | XDG `~/.config/living-plan` home, env overrides, legacy migration |
| `src/serviceLog.ts`, `src/clientLog.ts` | Development log of errors, warnings, and logs. Files under `~/.config/living-plan/logs`. Read with `live-plan logs` |
| `src/httpServer.ts` | `Bun.serve` binding for an Elysia app |
| `src/agentEvents.ts` | Client-side SSE reader. Use `planApiUrl` so `/plans/<id>/` URLs resolve correctly |
| `src/parse.ts`, `src/planMdx/`, `client/planMdx.tsx`, `client/entries/`, `client/mdx/` | Plan file in. The page compiles it as MDX and renders the React plan |
| `client/mdx/docBlocks.tsx`, `client/planHeader.ts` | Document blocks (FileTree, Endpoint, DataModel, JsonView, AnnotatedCode, Tabs, Compare, Update, Properties, Path) and the plan header's eyebrow and facts ([ADR 0039](architecture/decisions/0039-document-first-page.md)). A new block also goes in `EMBED_NAMES` in `src/planMdx/outline.ts` and `ENTRY_SPECS` in `client/editor/entryEditors.tsx` |
| `src/planMdx/remarkBlockRanges.ts`, `src/planMdx/blockEdit.ts`, `client/editor/BlockEditor.tsx`, `client/planEditButton.ts`, `client/planBlockMove.ts` | Editing in place ([ADR 0040](architecture/decisions/0040-edit-in-place.md)): blocks carry `data-plan-block` source ranges, a card's Edit pill opens its editor where it sits (no frame, no Done: a press outside keeps it), the + bar under any block (or Add below in the grip's menu) opens an empty line below it, keeping an edit splices it into the file as an unapplied change, and Apply changes in `client/planMdx.tsx` publishes it. `src/planMdx/rebaseDraft.ts` merges unapplied changes onto an agent write, and `client/editor/dataTableEditor.tsx` (with `dataTableMdast.ts`) edits a DataTable as a grid. Text (paragraphs, headings, lists, quotes) and pipe table cells (`data-plan-cell-range`) show no pill: a click opens them in place with the caret there (`client/caretSpot.ts`), a double click with the word selected, a triple click with the line. Text inside a card that draws prose (a callout, an approval, a tab, a box) carries `data-plan-text`, opens the same way, and is not a block that moves. A card's title text carries `data-plan-title` (its attribute) and is edited in its own text (`client/titleEdit.ts`); `src/planMdx/titleEdit.ts` writes only the attribute's value. A new card that draws a title marks its text with `data-plan-title`. Every stamped block moves with the grip left of it (`client/planBlockMove.ts`, `moveBlock`): a drag, or Move up and Move down in its menu, which also has Add below and Delete; the parts a component draws inside itself do not. The grip stays while a block is edited: it finishes the edit first and finds the blocks again with `remapBlockStart`. Enter in edited text makes the next block and opens it (`EditFollow`). A component that draws a block passes `data-plan-block` to its root |
| `src/planSearch.ts`, `src/searchMatch.ts` | Search one plan block by block (`GET /api/search` on the local session and on the plan's Durable Object), or every plan a dashboard lists by title and text (`GET /api/dashboard/search` locally, `GET /api/account/search` on the host). Live by default; saved versions only when `version` asks. Exact unless `fuzzy=on`, which the dashboards send |
| `src/mcp/`, `src/planCheck.ts` | The MCP server on the service ([ADR 0043](architecture/decisions/0043-mcp-server.md)). `endpoint.ts` mounts `/mcp` with the SDK's `createMcpHandler` behind a bearer check. `planTools.ts` holds the tools: `plan_format` (`planFormatTool.ts`, shared with the Worker) and one per agent-facing command, calling the plan host in process. `oauthServer.ts` is the OAuth 2.1 server (discovery, registration, consent page, token, revoke). `oauthStore.ts` keeps agents and token hashes in `mcp-oauth.sqlite`. `planCheck.ts` is what `check` prints and `serve_plan` checks before it publishes. `waitTasks.ts` (shared with the Worker) and `localWaitTasks.ts` turn `wait_for_events` into an MCP task for a client with the tasks extension ([ADR 0045](architecture/decisions/0045-mcp-tasks-for-wait.md)) |
| `src/host/mcpHost.ts`, `src/host/mcpTools.ts`, `src/host/mcpOAuthStore.ts`, `src/mcp/oauthCore.ts`, `src/planCheckSource.ts` | The hosted MCP server on the Worker ([ADR 0044](architecture/decisions/0044-hosted-mcp-server.md)). `mcpHost.ts` routes `/mcp`, `/oauth/*`, and discovery before Elysia, with the account as the consent gate. `mcpTools.ts` holds the same tools by plan id and source, calling the plan's Durable Object. `mcpOAuthStore.ts` keeps clients, token hashes, pending consents, and codes in D1 tables it creates on first use. `mcpWaitTasks.ts` keeps `wait_for_events` tasks in D1 the same way and looks at the plan on each `tasks/get`. `oauthCore.ts` is the store interface and token helpers both servers share, with no Node imports. `planCheckSource.ts` checks a plan from its text without ELK |
| `src/host/reportError.ts` | Error-level logs on the hosted app, for [Cloudflare Issues](https://developers.cloudflare.com/workers/observability/issues/) (`observability.issues` in `wrangler.jsonc`). `reportError` skips expected results, keeps the stack, and withholds a message that could quote a plan |
| `src/webPush.ts`, `src/host/pushStore.ts`, `src/host/pushNotices.ts`, `src/pushWorker.ts`, `src/pushClient.ts` | Web Push on the hosted app ([ADR 0046](architecture/decisions/0046-web-push.md)). `webPush.ts` encrypts (RFC 8291) and signs (RFC 8292) with WebCrypto. `pushStore.ts` keeps the host's VAPID key and each account's subscriptions in D1 tables it creates on first use, and sends. `PlanObject.notifyOwner` sends a notice from `pushNotices.ts` after the agent's review, reply, or address, unless a page has the plan open. `pushWorker.ts` is the shell worker's `push` and `notificationclick`. `pushClient.ts` subscribes the browser from Settings, then Notifications |
| `src/errorReporting.ts`, `src/errorReportCleanup.ts`, `src/errorReportingSettings.ts`, `src/posthogClient.ts` | Browser errors from the hosted pages to PostHog ([ADR 0047](architecture/decisions/0047-browser-errors-to-posthog.md)). `src/client.tsx` starts it when `vite.config.ts` found a key. `errorReportCleanup.ts` rebuilds each report from allowed fields. `e2e/error-reporting.spec.ts` builds and serves the hosted app to test it |
| `src/mcpHarnesses.ts`, `src/settings/AgentsSection.tsx`, `src/mcpAgentsHtml.ts` | How to add the MCP server to each agent harness. The hosted Settings, then Agents, and the local plan page's Settings tab render the same list |
| `src/openUrl.ts` | Opens a page from the CLI (`serve`, `review`, `open`), the local MCP `serve_plan`, or the terminal dashboard: in the Living Plan Mac app when it can show it, then in the installed Living Plan web app (Chrome, Edge, Brave, Chromium) when that origin has one, else a browser tab. Resolves where it opened. `live-plan open` is how an agent on the account MCP server opens a page on the person's computer |
| `src/planProject.ts`, `src/routes/MoveToProject.tsx` | Which project a plan is listed under ([ADR 0049](architecture/decisions/0049-plan-projects.md)): the person's choice, then `project:` in the plan, then the Git repository name on the local service. Both are kept in `plans.meta`, as `projectChoice` and `project`. `groupPlans` in `src/dashboardFormat.ts` makes the sections |
| `src/host/projects.ts`, `src/mcp/projectTools.ts`, `src/routes/ManageProjects.tsx` | The projects in use, and renaming, merging, and removing them ([ADR 0050](architecture/decisions/0050-manage-projects.md)). `listProjects` and `planProjectChange` in `src/planProject.ts` hold the rules for both servers. Renames are in `user_settings.meta.projectRenames`; the local service has one such row, `local` |
| `client/ui/sheetDialog.tsx`, `bottomSheet` in `src/dashboardRows.ts` | A dialog that is a window on a computer and a drawer at the bottom of the screen up to 720px. The hosted pages use Base UI's Drawer. The local dashboard is a page without React, so its native dialogs use the class `dash-sheet` and `bottomSheet`, which adds the swipe |
| `src/dashboardLoading.ts` | Skeletons, the spinner, and the dimmed state both dashboards show while plans or search results load |
| `src/dashboardRows.ts`, `src/dashboardFormat.ts` | What both dashboards draw the same way: the plan list with its progress rings and open row, the tabs and popovers, their CSS and icons, and the helpers that order, filter, and describe plans. The local script inlines the helpers with `toString()`, so each stays self-contained |
| `src/workflow.ts`, `src/execution.ts` | Expected workflow and the live execution overlay |
| `client/` | React Flow canvas. It reads `window.__LIVE_PLAN_BASE__` and calls `/api/...` under that prefix |
| `src/host/` | Worker session for `--cloud`: Better Auth, D1 plan rows, Elysia routes, and one SQLite Durable Object per plan |
| `src/migrations/` | D1 migrations for accounts, settings, and published plan versions |
| `src/routes/`, `src/entry.ts`, `src/client.tsx` | The web application on that Worker. TanStack Start. `src/client.tsx` is the browser entry, registers the shell cache, and on a secure origin keeps a device copy of the open plan, the account, and the dashboard. The browser still compiles the plan MDX |
| `test/` | Bun test runner via `bun test ./test` |
| `examples/rate-limit.plan.md` | The fixture plan used by service tests |
| `src-tauri/`, `desktop/`, `scripts/build-desktop.ts`, `scripts/desktop-icon/`, `scripts/updater-manifest.ts` | The Mac app ([ADR 0036](architecture/decisions/0036-desktop-app.md)). A Tauri window whose own page (`desktop/`) shows setup on the first launch, then calls `connect`, which runs the bundled CLI's `dashboard --json --any-version` in local mode, or checks the hosted app answers in cloud mode, and loads the dashboard, or the plan a `living-plan://` link asked for. `desktop:stage` bundles `src/cli.ts` into `src-tauri/service/` with the files it reads beside itself, and copies Bun to `src-tauri/binaries/`. `desktop:icons` draws the icon. `src-tauri/src/update.rs` updates the app from GitHub releases, and `scripts/updater-manifest.ts` names the signed packages and writes the release's `latest.json` ([ADR 0041](architecture/decisions/0041-desktop-app-updates.md)) |
| `src/desktopNotices.ts`, `src/desktopNotices.css`, `src/releaseNotes.ts`, `src/settings/dialogFrame.css` | The app's own notices in the page ([ADR 0042](architecture/decisions/0042-update-notices-and-whats-new.md)): `desktop:stage` bundles them into `src-tauri/web/notices.js`, which every window runs. `update.rs` calls `window.__LIVING_PLAN_NOTICES__.update` for the update toast (progress, Restart now, Later), and `lib.rs` calls `.whatsNew` with the `whatsNew` that `desktop state` returns after a newer minor version. What's new is the Settings modal's frame, which `dialogFrame.css` holds for both |
| `src/desktopApp.ts` | Hands a plan or dashboard to the Mac app when it is installed: `living-plan://plans/<id>` and `living-plan://dashboard` on the local service, `living-plan://cloud/...` on the hosted app the desktop app knows. `openUrl` asks it first ([ADR 0037](architecture/decisions/0037-plans-open-in-the-desktop-app.md)) |
| `src/desktopConfig.ts`, `src/desktopCommand.ts`, `src/cliLauncher.ts`, `src/agentSkills.ts` | What the desktop app's setup screen runs ([ADR 0038](architecture/decisions/0038-desktop-setup-and-cloud.md)): `desktop.json` (local or cloud, cloud host, color mode, look), `live-plan desktop state|configure|install-cli`, and `live-plan skills list|install` |
| `desktop/bridge.js`, `src/desktopBridge.ts`, `src/DesktopModeSwitch.tsx` | The page side of the desktop app. The bridge marks the page (`data-desktop`) and makes the toolbar the title bar on macOS. The account menu carries the Local and Cloud switch, and a toolbar with no account menu shows it as two icons. Settings carries the setup buttons. All of them appear only under `html[data-desktop]` |

Home directory for the service is `~/.config/living-plan` (`$XDG_CONFIG_HOME/living-plan` when set), or `LIVE_PLAN_HOME` when set. The lock file is `registry.json`. The database is `registry.sqlite`. Development logs are under `logs/` in that home, or `LIVE_PLAN_LOG_HOME` when set. Older `~/.visual-living-plan` and `~/.living-plan` trees are migrated when idle ([ADR 0017](architecture/decisions/0017-xdg-config-home.md)).

## Invariants

- The plan file is the document. Responses, comments, execution, and review are keys in `plans.meta`. Submissions are rows in `plan_events`.
- The same plan path always maps to the same plan id.
- Browser API calls from a hosted page are prefixed with `/plans/<id>`. Root `/api/...` on the service is the catalog, the dashboard, and the service log, not a plan.
- `new URL('/api/plan', planUrl)` is wrong for a plan URL that has a path. Use `planApiUrl`.
- User submissions are pushed on the agent stream and stored in `plan_events`. `delivered_at` is set when the CLI acks. Do not poll `/api/plan` from the CLI.
- The agent stream on the service requires a bearer token. Browser submission routes stay open on loopback. Every request from a loopback peer must name this machine in `Host` (a loopback name, `living-plan.local`, or the `--host` value), so a DNS-rebound page is refused. A write that carries an `Origin` must come from the same host, so another website cannot submit through the browser. The CLI sends no `Origin`. Both checks are `src/requestGuard.ts` and return 403. With LAN publishing on, a non-loopback peer needs the LAN secret before a plan page or plan API succeeds.
- A plan session is closed on `live-plan close`, and when it has no open browser or agent stream and `lastSeenAt` is 6 hours old. Approve and deny return that session to watch and leave it open. Iterate leaves it open in review.
- Restart the service when the package version in the lock file does not match the CLI.
- Commands that wait on the agent stream reconnect after a drop or a service restart, and stop only on a refusal, their timeout, or a stream that never connected. Do not add a waiting command that reads `readAgentEvents` directly; go through `followAgentEvents` in `src/agentStream.ts`.
- Entering review clears the last verdict only after an agent has acked its `review` row.
- The agent-facing commands are `check`, `serve`, `events`, `mode`, `reply`, and `close` ([ADR 0035](architecture/decisions/0035-six-plan-commands.md)). `open` only shows a page on this computer and changes no plan state; it is for an agent on the account MCP server, which cannot open a page itself. Keep `review`, `watch`, `wait`, `addressing`, and `address` working as shortcuts. After an approval the run follows the plan file; an explicit `execution stop` turns that off until the next approval.
- The service process stays running after `serve`, `events`, `wait`, `review`, `dashboard`, and `tui` exit, and after the desktop app quits.
- The desktop app uses a running service of any version (`dashboard --any-version`) and never restarts one. It starts its own copy only when none is running.
- A `living-plan://` link names a page by plan id, never by URL, so a link from a website can only open a page on a host the app already knows: the local service, or the hosted app from setup or `account login`.
- A page in a desktop app window gets no Tauri API and none of the app's commands. It reaches the app only by following `living-plan://switch/<mode>` and `living-plan://setup` links, which count only from inside an app window. A remote origin's one capability is moving the window. Do not add a remote capability for an app command: plan pages run code an agent wrote.
- The desktop app updates only as a whole `.app`, signed with the updater key whose public half is `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`. Do not give a page a capability for the updater plugin. Keep `createUpdaterArtifacts` off in the base config: only the release workflow, which holds the key, turns it on.
- The app tells the person about updates and release notes in the page, through its own notices script, not native dialogs ([ADR 0042](architecture/decisions/0042-update-notices-and-whats-new.md)). The script stays in its shadow root and draws only what the app hands it. Its buttons are `living-plan://update/...` and `living-plan://notes/seen` links, and the app acts on one only when its own state agrees: a page can follow any of them. A changed notice shape changes `Notice` in `update.rs` and `UpdateNotice` in `src/desktopNotices.ts` together.
- The desktop app keeps no settings logic in Rust. A new setting goes into `src/desktopConfig.ts` and `live-plan desktop`, and the app page calls it through a command that runs the bundled CLI.
- Every page toolbar is a `header` with the class `titlebar`. The desktop app pads and drags that element on macOS, so a new page keeps the class.
- A plan page's toolbar is fixed (`src/planPage.css`) and its column pads for it. The hosted plan page (`src/PlanShell.tsx`) takes only `hostToolbarControlsCss`; the dashboards' sticky bar (`hostToolbarBarCss`) would leave its height again as empty space above the plan.
- The bundled service in the desktop app reads its files at the same paths relative to `dist/cli.js` as the npm package does. A new file the service reads at runtime goes into `SERVICE_ASSETS` in `scripts/build-desktop.ts`. A dependency must still bundle with `bun build`.
- The MCP tools mirror the agent-facing commands, plus `plan_format` and `list_projects`. `check` has no tool of its own: `serve_plan` runs it and refuses a plan with an error. `src/planFormat.generated.ts` is built from `skills/live-plan/primitives.md` and `examples/rate-limit.plan.md` by `bun run build:plan-format`; run it after changing either, and `test/planFormat.test.ts` checks it.
- The live-plan skill leads with the MCP tools; the command line is its last section. A change to what a tool does changes the skill's Loop too. A change to what one of those commands does changes its tool in `src/mcp/planTools.ts` too. Keep each tool to the plan path and a few arguments.
- Only a loopback peer can answer the MCP consent page. Do not let a LAN or `--host` peer allow an agent.
- MCP tokens are stored as SHA-256 hashes in `mcp-oauth.sqlite`, not in the plan store, which keeps the same tables as D1.
- `wait_for_events` returns an MCP task only to a 2026-07-28 request that declares `io.modelcontextprotocol/tasks`; every other client keeps the blocking call, and both return the same result. A task belongs to the agent (locally) or account (hosted) that started it, and another one reads as not found.
- The hosted MCP tools mirror the local ones, by plan id and source instead of path. A tool added or changed on one server changes on the other, and in `skills/live-plan/SKILL.md`.
- A browser error report carries no plan id, title, text, comment, token, or email address. Do not pass an error message, or a new field, through `src/errorReportCleanup.ts` as it is. Import `src/posthogClient.ts` only from `src/errorReporting.ts`, and never from code the local service, CLI, or desktop app loads.
- On the hosted app, a catch that turns an unexpected error into a 500 or a tool error calls `reportError` with a fixed phrase first. Do not pass an error to `console.error` directly: a parser's message can quote the plan. A refusal the caller should read is a `PlanRoomError`, or an `ExpectedError` in a tool, and is not logged.
- A hosted plan page answers 403 for another account's plan and 404 for a plan or version that is not there. The loaders in `src/planFns.ts` return the refusal with its status, and the route shows `src/PlanRefusal.tsx`. Throw from a loader only for a real failure: Start answers 500 for anything thrown.
- `src/entry.ts` sends `/_serverFn/` to TanStack Start. A page opened from inside the app loads its data there, so a server function checks the session itself.
- Hosted MCP tools reach only plans whose `user_id` is the token's account. The consent page answers only the account it was opened for, and only from the same origin.
- Code under `src/host/` and what it imports must run in workerd: no `node:` modules, no ELK. Keep a Worker import from pulling in `src/planCheck.ts`, `src/workflow.ts` layout, or `src/agentEvents.ts`.
- A `workflow` block is required in a plan. `check` fails without it.
- While execution is active, plan forms and review return HTTP 409.
- Diagnostic logs are not submissions and are not shown on the page. They are files under `~/.config/living-plan/logs` (one registry file per day, one file per plan). `live-plan logs` reads them without a running service, and a restart leaves them in place.

## Working on a change

This project runs on Bun, not Node. Use `bun` for installs, scripts, and tests. The built CLI (`dist/cli.js`) starts with `#!/usr/bin/env bun` and imports without file extensions, so `node dist/cli.js` fails. `bun.lock` is the lockfile.

```bash
bun install
bunx playwright install chromium   # once, for the tests that open a browser
bun test ./test
bun run typecheck
bun run test:e2e
```

The desktop app (`src-tauri/`) also needs Rust. It ships for macOS: `bun run desktop:build` on a Mac writes the `.app` and a `.dmg`. `bun run desktop` opens a development window on any platform with the Tauri prerequisites, but `living-plan://` links reach only a bundled app. Its Rust tests are `cargo test --manifest-path src-tauri/Cargo.toml`, after `bun run desktop:stage` has put the staged service and Bun in place.

`bun test ./test` is the same as `bun run test`. Service behavior is covered in `test/planService.test.ts`. The older registry catalog is covered in `test/registry.test.ts`. A few unit tests open headless Chromium through Playwright, so they fail until the browser is installed.

`bun run test:e2e` builds the page client, starts the e2e plan servers from `scripts/e2e-server.ts`, and runs the Playwright specs in `e2e/`. The plan's code blocks finish drawing after the plan renders and change its height, so a spec that reads a scroll position calls `waitForCodeBlocks` from `e2e/fixtures/codeBlocks.ts` first.

### Continuous integration

`.github/workflows/test.yml` runs two jobs on every pull request and every push to `main`:

| Check | Runs |
|---|---|
| `Unit tests` | `bun run typecheck`, then `bun run test` |
| `E2E tests` | `bun run test:e2e`. Traces of failed tests are uploaded as the `playwright-results` artifact |

`publish.yml` calls the same workflow, so a release is published to npm only when both checks pass. It runs on a published release and on a push to the `releases` branch, where it first publishes release `v` + package.json's version at the pushed commit (text from `docs/changelogs/`) and then calls `desktop.yml` with that tag, because a release made with the workflow's own token starts no other workflow. The npm publish stays in `publish.yml` itself: npm checks the trusted publisher against the workflow that starts the run. `desktop.yml` builds the Mac app for Apple silicon and Intel for pull requests that touch it, by hand, and for a published release, where it attaches the `.dmg` files to the release. To block a merge on a failure, a repository admin requires the `Unit tests` and `E2E tests` checks on `main` in Settings → Rules → Rulesets (or Settings → Branches).

When a change alters how plans are hosted, how agents are notified, or what survives a restart, add an architecture decision under [docs/architecture/decisions](architecture/decisions/README.md) and update [docs/architecture/README.md](architecture/README.md) if the current picture changed. Update [docs/agent-guidelines.md](agent-guidelines.md) and [skills/live-plan/SKILL.md](../skills/live-plan/SKILL.md) when the CLI contract changes. Leave [skills/live-plan/primitives.md](../skills/live-plan/primitives.md) alone unless the plan vocabulary changed.

Record a decision when it replaces an earlier one. Mark the old decision superseded and link the new one. Do not delete the old record.
