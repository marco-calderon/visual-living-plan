# Visual Living Plan

Agent-authored visual plans for human interaction — closer to [Visual Plan](https://visualplan.dev/) than to a workflow builder.

The agent owns a `.plan.md` file. Humans open a browser URL to:

- see live status as phases update
- answer choices, forms, questions, and approval gates
- follow a **workflow diagram** (React Flow) that shows the expected execution plan before the run starts, then tracks the live run while plan forms are locked

Agents drive a plan through an MCP server: the one in the Mac app, for plans on your computer, or the one on your Living Plan account.

How the app is structured, with diagrams for the local Bun service, the TanStack Start app, the Worker, and plan-page rendering: [docs/architecture/README.md](docs/architecture/README.md). Decisions sit beside that page. Context for working in this repo: [docs/context.md](docs/context.md).

## Quick start

Connect your agent to one of the two MCP servers. Both have the same tools, and both sign the agent in with OAuth: a Living Plan page opens, and you choose Allow.

| Server | Address | Plans |
|---|---|---|
| Your account | `https://plan.logspace.qzz.io/mcp` | On your Living Plan account, on every device |
| This computer | `http://127.0.0.1:9477/mcp` | On this computer. The [Mac app](#desktop-app) runs this server |

```bash
claude mcp add --transport http --scope user living-plan https://plan.logspace.qzz.io/mcp   # Claude Code
```

Claude takes the account server as a custom connector. Codex, Cursor, VS Code, Gemini CLI, and Windsurf take either one as a streamable HTTP server. The hosted dashboard shows the steps for each agent under Settings, then Agents, and the local dashboard under **Agents**. On Linux and Windows, use the server on your account.

Then ask the agent for a plan. It publishes the plan and gives you the page's address.

`examples/component-showcase.plan.md` holds every component a plan can use. `examples/tables.plan.md` shows the tables, and `examples/rate-limit.plan.md` is a short plan.

### Plans on this computer

One plan service hosts every plan on the computer, at `127.0.0.1:9477`. The Mac app starts it, and it keeps running after the app quits. Each plan has the page `http://127.0.0.1:9477/plans/<id>/`. Plans are stored in SQLite (`~/.config/living-plan/registry.sqlite`) and come back when the service restarts. The **Plans** button on a page lists the open plans, and `/dashboard` shows every plan with the day, week, and month numbers. Errors and logs for development are files in `~/.config/living-plan/logs`.

A choice, form, question, approval, review, or comment stays stored for its plan until an agent reads it with `wait_for_events`.

To open plans from a phone on the same network, open **Agents** on the local dashboard and turn on **Local network sharing**. It is off by default.

### Your own host

The hosted app is a Cloudflare Worker, and you can deploy your own. The steps are in [docs/cloud-host.md](docs/cloud-host.md).

### Work on this repository

```bash
bun install
bun run service     # the plan service of this checkout, in the foreground
bun run dev         # the hosted app on local workerd
```

Bun runs the service, the scripts, and the tests. Context for a change: [docs/context.md](docs/context.md).

To release, bump the version with its changelog in `docs/changelogs/`, merge to `main`, then push `main` to the `releases` branch: `git push origin main:releases`. After the tests pass, `publish.yml` makes GitHub release `vX.Y.Z` for the version in package.json, with that version's changelog as its text, and builds the Mac app for it. A commit that already has its tag is not released again, and a version already released from another commit stops the run. No release publishes to npm ([ADR 0059](docs/architecture/decisions/0059-mcp-only.md)).

### Desktop app

Living Plan also runs as a Mac app, built with [Tauri](https://tauri.app) in `src-tauri/`. It opens the dashboard in its own window, and plans open from there. It needs no other install: the app ships the plan service and the Bun runtime, and starts the service when none is running. When one is already running, the app uses it, and replaces it if it is older than the app. The service keeps running after the app quits. Pages on the service stay in the app, a plan opened from the **Plans** menu gets its own window, and other links open in your browser. It runs on macOS 13 or later, on Apple silicon and Intel. There is no Linux or Windows build: use the hosted app there.

The first time an agent publishes a plan on this computer, its page opens in the app. The app focuses the window that already shows the plan, or opens one. An agent on the account server opens a hosted plan with a `living-plan://cloud/plans/<id>` link. Without the app, the page opens in the Living Plan web app when you installed it from Chrome, Edge, Brave, or Chromium, and in a new browser tab otherwise.

The first launch shows a short setup, one step at a time:

| Step | What you choose |
|---|---|
| Plans | This computer, or a cloud host you enter. The app opens there each time, and **Local** and **Cloud** in the toolbar switch between the two |
| Look | Color mode (system, light, dark), accent color, and syntax theme. They are also in Settings |
| Agent skills | Install the live-plan skill into Claude Code, Codex, Cursor, Gemini CLI, OpenCode, or `~/.agents` |

Setup opens again from Settings on any page, and from **Plans**, then **Setup**, in the menu bar. On macOS the page toolbar is the window's title bar. Cloud mode needs a connection, and when the host does not answer the app offers the plans on this computer. In the app, sign in to a hosted Living Plan with email or GitHub; Google refuses sign-in from an embedded window.

The `.dmg` for each release is attached to the GitHub release by `.github/workflows/desktop.yml`. The app is signed ad hoc, not notarized, so the first launch asks you to allow it in System Settings, Privacy & Security.

After that the app updates itself. It checks the latest GitHub release shortly after it opens and every few hours and downloads a newer version in the background. A notice at the top right of the window shows the download's progress, then offers **Restart now**; **Later** keeps the new version for the next launch. **Living Plan > Check for Updates…**, or **Check for updates** in Settings, checks now and answers in the same notice. After an update to a new minor version, the app opens **What's new** once, with that release's new features, improvements, and fixes. Updates are signed, and the app checks each one against the public key it ships with. macOS does not ask you to allow the app again, because the app downloads the update itself rather than through a browser. The plan service keeps running until the new app opens, which then starts its own version.

Maintainers sign updates with an updater key, which is separate from Apple signing and needs no Apple account:

1. Generate it on your own machine: `bun tauri signer generate -w ~/.tauri/living-plan.key`. Keep the private key and its password out of the repository.
2. Put the contents of `~/.tauri/living-plan.key.pub` in `plugins.updater.pubkey` in `src-tauri/tauri.conf.json` and commit it.
3. Add the repository secrets `TAURI_SIGNING_PRIVATE_KEY` (the contents of `~/.tauri/living-plan.key`) and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

From then on each published release gets `Living.Plan_<version>_<arch>.app.tar.gz`, its `.sig`, and `latest.json` beside the `.dmg` files ([ADR 0041](docs/architecture/decisions/0041-desktop-app-updates.md)).

To build the app on a Mac from a checkout you need Rust:

```bash
bun install
bun run desktop          # a development window
bun run desktop:build    # Living Plan.app and a .dmg under src-tauri/target/release/bundle/
bun run desktop:install  # build the .app for this Mac and install it into /Applications
```

`desktop:install` quits a running Living Plan, replaces `/Applications/Living Plan.app`, checks its signature, registers it for `living-plan://` links, and opens it. `--dmg` also builds the disk image, `--no-launch` skips opening it, `--skip-build` installs the last build, and `--dest DIR` installs somewhere else.

Both run `bun run desktop:stage` first, which bundles the plan service into `src-tauri/service/`, and copies this machine's Bun to `src-tauri/binaries/`. `bun run desktop:icons` redraws the app icon. How the app is put together: [ADR 0036](docs/architecture/decisions/0036-desktop-app.md), how plans reach it: [ADR 0037](docs/architecture/decisions/0037-plans-open-in-the-desktop-app.md), and setup, hosted plans, and the title bar: [ADR 0038](docs/architecture/decisions/0038-desktop-setup-and-cloud.md).

### Workflow canvas

The page has **Plan** and **Workflow** tabs, in a floating bar under the title bar. The Workflow tab draws the required `workflow` block, which is the execution path, before the agent starts the run. Select a step to jump to the matching section in the plan. A plan with no workflow block yet shows the sample retry loop from `examples/execution-graph.json` until that block is present.

After an approval, the run follows the plan file. The first edit that marks a phase `active` starts it, and plan forms and gates are locked until the last step is done or one fails. The same Workflow tab shows the live run in [React Flow](https://reactflow.dev).

`POST /api/execution/start`, `push`, and `stop` set a run by hand and are not MCP tools. The body can have:

- `graph` — portable `{ nodes, edges }` (preferred; adapter-agnostic)
- `scene` — optional adapter-specific extras

React Flow draws cycles between different nodes. A self-loop (`from` and `to` are the same id) uses a custom arc, because the built-in edge paths collapse onto the node. A separate card can close a loop instead: give the return edge `fromSide` and `toSide` (`top`, `right`, `bottom`, or `left`) so it does not sit on the forward path. Optional edge `label` is drawn on the arc or the return edge. `examples/execution-graph.json` closes one loop with a Retry step: `tests → retry → implement`.

## Why this exists

Visual builders optimize for humans drawing graphs. Living Plan optimizes for **agents communicating**:

| Need | Mechanism |
|------|-----------|
| Show current status | `phase` blocks + file watch reload |
| Ask for direction | `choice`, `form`, `questions`, `approve` |
| Converge on a plan | review bar + iteration diffs |
| Show the execution path | required `workflow` block, drawn on the Workflow tab before the run |
| Show a figure in the plan text | mermaid fence in the plan markdown or a block body |
| Show a table in the plan text | pipe table in the plan markdown or a block body |
| Show source in the plan text | fenced code block with a language, highlighted in the plan |
| Show live execution | Same Workflow tab, React Flow canvas via `/api/execution` |
| Local + cloud | same file + HTTP server URL |

## Plan vocabulary

See `examples/rate-limit.plan.md`, `examples/form-controls.plan.md`, and `skills/live-plan/primitives.md`. A plan is MDX components.

- `<phase>` — status timeline
- `<callout>` — note / tip / risk / decision / warning. A callout can contain another component, such as a choice
- `<choice>` / `<form>` / `<questions>` / `<approve>` — human interactions. Options, fields, and question items are nested components. A form field is `text`, `number`, `textarea`, `select`, `checkbox`, or `stepper`. Checkbox and stepper forms save on each change. Text forms use Submit, then Edit.
- `<checklist>` — definition of done. Those done flags stay in the plan file.
- `<workflow>` — required execution path. The body is one line per step with the columns `id | label | ref | detail` (no header row), then `--`, then one `from -> to` line per edge. A `workflow` fence may wrap that table. `ref` is the plan block id a click jumps to. The Workflow tab draws this block before the run, and the live run follows it
- mermaid — a figure in the plan text. Use a fence whose language is `mermaid`, in the plan markdown or inside a phase, callout, or approve component. `<Mermaid>` draws the same figure
- table — a pipe table in the plan markdown or a block body. The row under the header is `| --- |`. Use `:---`, `---:`, or `:---:` in that separator to align a column left, right, or center. A blank line ends the table
- `<DataTable>` — an optional state filter. `search` and `sort` on a `<Column>` are off until set. Pagination appears at 100 rows. `<Cell wrap>` breaks a cell onto more than one line. `<Cell wrap="40%">` wraps it inside 40% of the table. `<Column wrap>` and `<DataTable wrap>` wrap every long cell in that column or table. Cells without `wrap` stay on one line, and the table scrolls sideways when those columns do not fit. Cells can hold chips, pills, lists, checkboxes, and other plan components. See `examples/data-table.plan.md`
- code — a highlighted source block with line numbers, starting at 1. Add `start=40` after the language to number the snippet from another line. Use any fence language other than `mermaid` (`ts`, `python`, `bash`, and so on), in the plan markdown or inside a phase, callout, or approve component. A fence with no language still renders as code
- diff — a unified diff rendered as hunks. Use a `diff` or `patch` fence, or add `diff` after the language (`ts diff`). Include `---` / `+++` file headers and `@@` hunk ranges; those ranges are the line numbers. A hunk without file headers still renders
- `<BarChart>` and `<LineChart>` — a chart. One `label, value` row per line. `ariaLabel` names it for a screen reader; without it, the chart uses its `title`
- `<Chip>` and `<Pill tone="success|warning|danger|neutral">` — short labels. They are not plan entries
- `<Stack>`, `<Row>`, `<Box>`, `<HStack>`, `<VStack>`, `<ResponsiveStack>` — layout only. They are not plan entries

## Execution canvas adapters

Execution rendering goes through a small port/adapter layer:

- `client/execution-canvas/port.ts` — adapter contract
- `client/execution-canvas/toCanvasModel.ts` — maps `ExecutionState` → portable model
- `client/execution-canvas/adapters/reactFlow/` — current React Flow adapter
- `client/execution-canvas/registry.ts` — set `ACTIVE_EXECUTION_CANVAS_ADAPTER_ID`

To swap libraries later, add another adapter and change the active id. Keep agent payloads on `graph` so the API stays stable.

## Theme

The **Settings** tab offers **8 accent presets** (teal, cyan, sky, blue, violet, magenta, rose, amber) plus a custom color picker. Presets are chosen to stay readable on both light and dark surfaces. The choice is saved to `live-plan.config.json` beside the plan file (see `examples/live-plan.config.json`). The page follows a change to that file.

## API

- `GET /` — interactive HTML page (Plan + Workflow + Settings tabs)
- `GET /api/plan` — plan metadata, responses, pending interaction ids, execution state, `planned` workflow graph, and `theme`
- `GET /api/execution` — current execution canvas state, including `planned` (the expected workflow from the plan) even while execution is idle
- `PUT /api/execution` — set execution state (`active`, `step`, `detail`, `graph`, `scene`)
- `POST /api/execution/start` / `push` / `stop` — turn a run on, update it, or turn it off. Send any of `step`, `detail`, `graph`, `scene`; the host keeps the rest
- `GET /api/events` — browser SSE (`hello`, `reload`, `interaction`, `review`, `comment`, `mode`, `execution`, `theme`, `error`, `ping`). `hello` is first on every connection, so a page that reconnects catches up
- `GET /api/agent-events` — agent SSE. On the shared service this requires the plan token or the service token. `hello` includes responses, review, comments, execution, and `pending` (`plan_events` rows whose `delivered_at` is empty). A live submission arrives as `notice`.
- `POST /api/agent-events/ack` — `{ "ids": ["evt_..."] }` sets `delivered_at`. The MCP tool calls this when it returns them.
- `POST /api/comments` — comment on one plan part. `POST /api/comments/:id/reply` appends the reply text. `POST /api/comments/:id/address` marks it answered with outcome `implemented` (default), `errored`, or `issues`. The MCP tool `reply_to_comment` does both.
- `POST /api/mode` — set the session to `watch`, `comment`, or `review`. The open tab follows.
- `POST /mcp` — the MCP server (protocol 2026-07-28 and the 2025 revisions). Takes an OAuth bearer token; a request without one gets 401 pointing to `/.well-known/oauth-protected-resource/mcp`
- `/.well-known/oauth-authorization-server`, `POST /oauth/register`, `GET`/`POST /oauth/authorize`, `POST /oauth/token`, `POST /oauth/revoke` — the OAuth 2.1 server agents sign in with. Allow is accepted only from a browser on this machine
- `GET /api/processes` — plans hosted by the service (directory, git status, site URL). `status` is `ok`, `offline`, or `disabled`
- `GET /dashboard` — how far every plan is, by project: a line of steps for each plan, the plans that wait on you first, or all the diagrams on one canvas. Open a row for its diagram, details, and actions. Activity has the day, week, and month numbers
- `GET /api/dashboard?period=day|week|month` — the same summary and rows as JSON.
- `GET /api/progress` — the dashboard's plans with their steps as JSON. `GET /progress` redirects to the dashboard.
- `GET /api/plans` — every stored plan run, including executed and interrupted
- `GET /api/theme` / `PUT /api/theme` — read or set accent color (`{ "accent": "#hex" }`), persisted to the theme config file
- `POST /api/interactions/:id` — submit an interaction response (409 while execution is live)
- `POST /api/review` — submit Approve / Deny / Iterate (review mode; 409 while execution is live). Approve and deny return the session to watch. Iterate leaves it in review.

## For agents

- MCP tools: `plan_format` (the plan format and an example, so an agent needs no skill), `list_projects`, `list_plans` (read-only, the plans on the dashboard and their steps), `serve_plan` (which also checks the plan), `wait_for_events`, `set_mode`, `reply_to_comment`, `update_run` (a custom live diagram, or a run started and stopped by hand), and `close_plan`. See [ADR 0043](docs/architecture/decisions/0043-mcp-server.md) for the local server and [ADR 0044](docs/architecture/decisions/0044-hosted-mcp-server.md) for the hosted one.
- Guideline: [`docs/agent-guidelines.md`](docs/agent-guidelines.md)
- Skill: [`skills/live-plan/SKILL.md`](skills/live-plan/SKILL.md). The Mac app's setup installs it. From this repo, `npm run skills:install` copies it and the other project skills into `~/.agents/skills`.
- Primitive schemas: [`skills/live-plan/primitives.md`](skills/live-plan/primitives.md)

## License

MIT
