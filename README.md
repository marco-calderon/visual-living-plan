# Visual Living Plan

Agent-authored visual plans for human interaction — closer to [Visual Plan](https://visualplan.dev/) than to a workflow builder.

The agent owns a `.plan.md` file. Humans open a browser URL to:

- see live status as phases update
- answer choices, forms, questions, and approval gates
- follow a **workflow diagram** (React Flow) that shows the expected execution plan before the run starts, then tracks the live run while plan forms are locked

Works for local agents (file + localhost URL) and is shaped so a cloud agent can host the same server and share the URL.

How the app is structured, with diagrams for the local Bun service, the TanStack Start app, the Worker, and plan-page rendering: [docs/architecture/README.md](docs/architecture/README.md). Decisions sit beside that page. Context for working in this repo: [docs/context.md](docs/context.md).

## Quick start

The CLI and both HTTP servers run on [Bun](https://bun.sh). The plan page and the registry are [Elysia](https://elysiajs.com) apps. Sessions and finished runs are stored in SQLite.

```bash
bun install
bun run serve -- examples/rate-limit.plan.md
```

`examples/component-showcase.plan.md` shows every component a plan can hold on one page, grouped by kind: text and labels, callouts and checklists, code and diagrams, tables, charts and data views, layout, and the cards that ask the reader for an answer. `examples/tables.plan.md` is the table showcase: a pipe table in the plan text, and the same syntax inside a phase and a callout.

The command prints a URL and waits for a submission. Open the URL. Edit the example file, change a phase `status`, and the page reloads. Click a choice, submit a form, comment, or approve or deny. This command prints that JSON and exits. The page stays up. Run `events --url <printed-url>` again after each exit so a pending comment or verdict is delivered. After an approval, `watch --url <printed-url>` stays running while the plan executes. Stop it when execution is finished. `--detach` registers the plan and returns without waiting.

### Running plans

One plan service on loopback hosts every plan. It listens on `127.0.0.1:9477`. `serve` registers a plan and prints undelivered submissions, then exits. The printed URL is `http://127.0.0.1:9477/plans/<id>/`. The page stays up after the command exits. Sessions are stored in SQLite (`~/.config/living-plan/registry.sqlite`) and come back if the service restarts. Every planner page has a **Plans** button that lists those plans: directory, git branch and dirty state, and a link that opens that plan. The service home page is the same list. **Dashboard** (`/dashboard`, or `live-plan dashboard`) summarizes the hosted plans and the ones that have finished, for the local day, week, and month. `live-plan logs` prints the development log of errors, warnings, and logs (`--level error`, `warn`, or `log`; `--day YYYY-MM-DD` for one registry day; `--url` for one plan). Those files live in `~/.config/living-plan/logs` and stay after a restart. That list is not on the page. `live-plan tui` is that registry in the terminal. It starts the service when none is running, lists running plans, and reads `GET /api/dashboard?period=day|week|month` (day by default) with active plans first. Quitting the terminal leaves the service up. A clean close is executed. An idle drop, or a private process whose heartbeat went stale, is interrupted. The plan file is copied into `~/.config/living-plan/plans/`.

A choice, form, question, approval, review, or comment is stored for that plan until a CLI prints it. `serve` and `events` print the ones not yet delivered and exit. `wait` uses the same stream and returns when one id is answered. A different plan does not see them.

```bash
npm run processes
live-plan processes
```

`--no-registry` serves that one plan in its own process instead. `--registry-port` changes the service port. `live-plan registry` runs the service in the foreground; `serve` and `review` start it when it is not already up. `live-plan close --url <plan-url>` drops a plan.

`serve --cloud` and `review --cloud` host that plan on a signed-in Worker instead. Sign in once with `live-plan account login --url https://host`. On a VM or cloud agent with no browser, add `--headless`, open the printed page on any device, and run the `--token` command it shows. The local service is unchanged when the flag is omitted. Deploy steps are in [docs/cloud-host.md](docs/cloud-host.md).

### Install the command

This is the same kind of install as [Visual Plan](https://visualplan.dev/)'s `npm i -g vplan`. The package name on the registry is `visual-living-plan`. Publishing runs `prepack`, which compiles `dist/cli.js` into the tarball. `npm i -g` downloads that tarball and links the `live-plan` and `visual-living-plan` commands onto your PATH. It does not clone the repo and does not compile anything on your machine.

Bun has to be on `PATH`. The published command's shebang is `bun`.

```bash
npm i -g visual-living-plan
live-plan --help
live-plan check "$(npm root -g)/visual-living-plan/examples/rate-limit.plan.md"
```

`check` prints the workflow block. That block is required: it is the execution path. `serve` and `review` draw it on the Workflow tab before a run starts. The page opens in a browser the first time a plan is served. Serving or reviewing the same plan again leaves the open tab alone. Pass `--no-open` when a browser should not launch, or `--open` to open it again. On a Mac with the Living Plan app installed, a plan on this machine opens in that app (see Desktop app below). Otherwise, when Living Plan is installed as an app in Chrome, Edge, Brave, or Chromium, the page opens in that app window instead of a tab. Set `LIVE_PLAN_OPEN=browser` to always use a tab.

The name is not on the registry until it is published. From a checkout, `npm publish --access public` packs the built CLI and uploads it. A GitHub release runs the same publish through `.github/workflows/publish.yml`, after a trusted publisher for `visual-living-plan` is configured on npm.

To release, bump the version (with its changelog in `docs/changelogs/`), merge to `main`, then push `main` to the `releases` branch: `git push origin main:releases`, or merge a pull request into `releases`. After the tests pass, `publish.yml` publishes GitHub release `vX.Y.Z` for package.json's version, with that version's changelog section as its text, then publishes to npm and builds the Mac app for it. A commit that already has its tag is not released again, and a version already released from another commit stops the run. Publishing a release by hand on GitHub still works the same way.

### Desktop app

Living Plan also runs as a Mac app, built with [Tauri](https://tauri.app) in `src-tauri/`. It opens the dashboard in its own window, and plans open from there. It needs no Bun, npm, or CLI install: the app ships the CLI and the Bun runtime, and starts the plan service when none is running. When agents already started one, the app uses it, whatever its version. The service keeps running after the app quits, as it does after `live-plan dashboard`. Pages on the service stay in the app, a plan opened from the **Plans** menu gets its own window, and other links open in your browser. It runs on macOS 13 or later, on Apple silicon and Intel. Linux and Windows builds come later.

When the app is installed, a plan an agent serves opens in it. `serve` and `review` hand the plan to the app with a `living-plan://plans/<id>` link, and `live-plan dashboard` uses `living-plan://dashboard`. The app focuses the window that already shows the plan, or opens one. Without the app, the plan opens in the Living Plan web app when you installed it from Chrome, Edge, Brave, or Chromium, and in a new browser tab otherwise. `LIVE_PLAN_DESKTOP=0` skips the Mac app, and `LIVE_PLAN_OPEN=browser` always uses a tab. A hosted plan (`--cloud`) opens in the Mac app too, once the app knows that host.

The first launch shows a short setup, one step at a time:

| Step | What you choose |
|---|---|
| Plans | This computer, or a cloud host you enter. The app opens there each time, and **Local** and **Cloud** in the toolbar switch between the two |
| Look | Color mode (system, light, dark), accent color, and syntax theme. They are also in Settings |
| Command line | Install `live-plan` on your PATH, running the copy inside the app. No Bun or npm needed |
| Agent skills | Install the live-plan skill into Claude Code, Codex, Cursor, Gemini CLI, OpenCode, or `~/.agents` |

Setup opens again from Settings on any page, and from **Plans**, then **Setup**, in the menu bar. The same installs work from a terminal: `live-plan skills install` copies the skill into every agent found on the machine (`--harness <id>` names one, `skills list` shows where it is), and `live-plan desktop install-cli` writes the launcher. On macOS the page toolbar is the window's title bar. Cloud mode needs a connection, and when the host does not answer the app offers the plans on this computer. In the app, sign in to a hosted Living Plan with email or GitHub; Google refuses sign-in from an embedded window.

The `.dmg` for each release is attached to the GitHub release by `.github/workflows/desktop.yml`. The app is signed ad hoc, not notarized, so the first launch asks you to allow it in System Settings, Privacy & Security.

After that the app updates itself. It checks the latest GitHub release shortly after it opens and every few hours and downloads a newer version in the background. A notice at the top right of the window shows the download's progress, then offers **Restart now**; **Later** keeps the new version for the next launch. **Living Plan > Check for Updates…**, or **Check for updates** in Settings, checks now and answers in the same notice. After an update to a new minor version, the app opens **What's new** once, with that release's new features, improvements, and fixes. Updates are signed, and the app checks each one against the public key it ships with. macOS does not ask you to allow the app again, because the app downloads the update itself rather than through a browser. The plan service keeps running through the restart.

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

Both run `bun run desktop:stage` first, which builds the package, bundles the CLI into `src-tauri/service/`, and copies this machine's Bun to `src-tauri/binaries/`. `bun run desktop:icons` redraws the app icon. Agents still use `npx --yes visual-living-plan`. How the app is put together: [ADR 0036](docs/architecture/decisions/0036-desktop-app.md), how plans reach it: [ADR 0037](docs/architecture/decisions/0037-plans-open-in-the-desktop-app.md), and setup, hosted plans, and the title bar: [ADR 0038](docs/architecture/decisions/0038-desktop-setup-and-cloud.md).

### Review mode

```bash
npm run review -- examples/rate-limit.plan.md --iteration 1
```

Blocks until Approve (`0`), Deny (`1`), or Iterate (`2`).

### Wait for one interaction

After `serve` prints a plan URL:

```bash
npm run wait -- fail-mode --url <printed-plan-url>
```

### Workflow canvas

The page has **Plan** and **Workflow** tabs, in a floating bar under the title bar. The Workflow tab draws the required `workflow` block, which is the execution path, before the agent starts the run. Select a step to jump to the matching section in the plan. A plan with no workflow block yet shows the sample retry loop from `examples/execution-graph.json` until that block is present.

While execution is active, Plan forms/gates are disabled. The same Workflow tab then overlays the live [React Flow](https://reactflow.dev) graph the agent pushes. Node ids that match the plan keep their plan reference.

```bash
npm run execution -- start --url <printed-plan-url> \
  --step "Implement middleware" \
  --detail "Editing gateway.ts" \
  --graph examples/execution-graph.json

npm run execution -- push --url <printed-plan-url> \
  --step "Add coverage" \
  --graph examples/execution-graph.json

npm run execution -- stop --url <printed-plan-url>
```

Agent payloads:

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

The **Settings** tab offers **8 accent presets** (teal, cyan, sky, blue, violet, magenta, rose, amber) plus a custom color picker. Presets are chosen to stay readable on both light and dark surfaces. The choice is saved to `live-plan.config.json` beside the plan file (see `examples/live-plan.config.json`). Agents can change it through the CLI:

```bash
live-plan theme get --plan examples/rate-limit.plan.md
live-plan theme set --accent #0369a1 --plan examples/rate-limit.plan.md
live-plan theme set --accent #0369a1 --url <printed-plan-url>
```

`serve` / `review` accept `--config path/to/live-plan.config.json`. While the server is up, prefer `--url` so the UI updates live; the config file is also watched on disk.

## API

- `GET /` — interactive HTML page (Plan + Workflow + Settings tabs)
- `GET /api/plan` — plan metadata, responses, pending interaction ids, execution state, `planned` workflow graph, and `theme`
- `GET /api/execution` — current execution canvas state, including `planned` (the expected workflow from the plan) even while execution is idle
- `PUT /api/execution` — set execution state (`active`, `step`, `detail`, `graph`, `scene`)
- `POST /api/execution/start` / `push` / `stop` — what `execution start`, `push`, and `stop` call. Send any of `step`, `detail`, `graph`, `scene`; the host keeps the rest
- `GET /api/events` — browser SSE (`hello`, `reload`, `interaction`, `review`, `comment`, `mode`, `execution`, `theme`, `error`, `ping`). `hello` is first on every connection, so a page that reconnects catches up
- `GET /api/agent-events` — agent SSE. On the shared service this requires the plan token or the service token. `hello` includes responses, review, comments, execution, and `pending` (`plan_events` rows whose `delivered_at` is empty). A live submission arrives as `notice`.
- `POST /api/agent-events/ack` — `{ "ids": ["evt_..."] }` sets `delivered_at`. The CLI calls this after it prints.
- `POST /api/comments` — comment on one plan part. `live-plan addressing` (`POST /api/comments/:id/addressing`) marks it reviewing. `live-plan reply` (`POST /api/comments/:id/reply`) appends the reply text. `live-plan address` (`POST /api/comments/:id/address`) marks it answered with outcome `implemented` (default), `errored`, or `issues`.
- `POST /api/mode` — set the session to `watch`, `comment`, or `review`. The open tab follows.
- `POST /mcp` — the MCP server (protocol 2026-07-28 and the 2025 revisions). Takes an OAuth bearer token; a request without one gets 401 pointing to `/.well-known/oauth-protected-resource/mcp`
- `/.well-known/oauth-authorization-server`, `POST /oauth/register`, `GET`/`POST /oauth/authorize`, `POST /oauth/token`, `POST /oauth/revoke` — the OAuth 2.1 server agents sign in with. Allow is accepted only from a browser on this machine
- `GET /api/processes` — plans hosted by the service (directory, git status, site URL). `status` is `ok`, `offline`, or `disabled`
- `GET /dashboard` — registry page for running and finished plans: a list with the plans that wait on you first, and each plan's facts and actions when you open its row. Activity has the day, week, and month numbers
- `GET /api/dashboard?period=day|week|month` — the same summary and rows as JSON. `live-plan tui` reads this route.
- `GET /progress` — how far every plan is, by project: a line of steps for each plan, or all the diagrams on one canvas. `GET /api/progress` is the same data as JSON.
- `GET /api/plans` — every stored plan run, including executed and interrupted
- `GET /api/theme` / `PUT /api/theme` — read or set accent color (`{ "accent": "#hex" }`), persisted to the theme config file
- `POST /api/interactions/:id` — submit an interaction response (409 while execution is live)
- `POST /api/review` — submit Approve / Deny / Iterate (review mode; 409 while execution is live). Approve and deny return the session to watch. Iterate leaves it in review.

## For agents

Agents should invoke the published CLI with bunx, or `live-plan` when that command is installed. Bun has to be installed. Do not use the `npm run` scripts above unless you are developing this repository.

```bash
bunx visual-living-plan serve path/to/work.plan.md
live-plan serve path/to/work.plan.md
live-plan events --url <printed-plan-url>
```

The first way to connect an agent is the MCP server. Add `https://plan.logspace.qzz.io/mcp` to the agent once (Claude takes it as a custom connector; Claude Code, Codex, Cursor, VS Code, Gemini CLI, and Windsurf as a streamable HTTP server), and choose Allow on the page that opens. Plans go to your Living Plan account. The hosted dashboard shows the steps for each agent under Settings, then Agents. See [ADR 0044](docs/architecture/decisions/0044-hosted-mcp-server.md).

The plan service on this computer is an MCP server too, at `http://127.0.0.1:9477/mcp`, for plans that stay local. `live-plan mcp` prints its URL, and the account one once the terminal is signed in. Both servers have the same tools: `plan_format` (the plan format and an example, so an agent needs no skill installed), and five that match the commands, `serve_plan` (which also checks the plan), `wait_for_events`, `set_mode`, `reply_to_comment`, and `close_plan`. Both sign an agent in with OAuth. See [ADR 0043](docs/architecture/decisions/0043-mcp-server.md).

The CLI above is the other way, for an agent without MCP.

- Guideline: [`docs/agent-guidelines.md`](docs/agent-guidelines.md)
- Skill: from this repo, `npm run skills:install` copies [`skills/live-plan/`](skills/live-plan/SKILL.md) and the other project skills into `~/.agents/skills`. Run it again to refresh those copies. [`skills/live-plan/SKILL.md`](skills/live-plan/SKILL.md)
- Primitive schemas: [`skills/live-plan/primitives.md`](skills/live-plan/primitives.md)

`npm install -g visual-living-plan` installs the `live-plan` command (`visual-living-plan` is the same program). Every plan includes a `workflow` block. That block is the execution path.

## License

MIT
