---
name: live-plan
description: >-
  Drive a living visual plan through the Living Plan MCP server (tools such as
  `serve_plan` and `wait_for_events`) so a human can watch phase status and
  answer choices, forms, questions, and approval gates in a browser. Use when
  work has multiple steps, needs a human decision before continuing, needs
  Approve/Deny/Iterate on a plan, should show highlighted source or a diff
  hunk, a markdown table or data table, a checklist, or the execution path
  before a run and then stream it live. Prefer the account server
  (`https://plan.logspace.qzz.io/mcp`); when its tools are missing, help the
  user add it. Skip for a
  one-step change or when the user asked for prose only.
---

# Live Plan

Keep one `.plan.md` file as the channel between you and the human. You write the plan and publish it. They watch a URL, answer interactions, and (in review) Approve, Deny, or Iterate.

The page follows [DESIGN.md](../../DESIGN.md): a white document in light mode and a quiet dark document in dark mode. Author the MDX components that page renders (`<phase>`, `<choice>`, and the rest in [primitives.md](primitives.md)). A workflow graph is the pipe table inside `<workflow>`.

Drive the plan with the Living Plan MCP tools. There is no command line: an agent without MCP cannot use Living Plan.

## Connect

Look for `serve_plan` and `wait_for_events` among your tools. If you have them, you are connected to a Living Plan MCP server, and every step below is a tool call. There are two servers. The tool arguments tell you which one you have:

| Server | Address | Names a plan by | Plans live |
|---|---|---|---|
| Account (preferred) | `https://plan.logspace.qzz.io/mcp` | the plan id `serve_plan` returned; `serve_plan` takes the whole plan as `source` | on the person's Living Plan account. The https page opens on any device, and the person can share it |
| This computer | `http://127.0.0.1:9477/mcp` | the plan file's absolute path, in `plan` | in the local plan service. Nothing leaves the computer, and no account is needed |

| Tool | Does | Arguments |
|---|---|---|
| `plan_format` | Returns the plan format and an example plan | none |
| `list_projects` | Lists the projects on the person's dashboard, with how many plans each has. Use one of these names as `project` when the plan belongs to it | none |
| `list_plans` | Lists the plans on the dashboard with their steps, those that wait for the person first. It changes nothing. You do not need it to work on a plan | `since` (an ISO time with a time zone), `project`, `limit` (default 30, at most 100), all optional |
| `serve_plan` | Checks the plan, publishes it, and returns its page URL | `source`, and `plan` once you have an id (account); `plan` (this computer) |
| `wait_for_events` | Waits for what the person submits | `plan`, `timeout_seconds` (default 300, at most 3600) |
| `set_mode` | Asks for a verdict (`review`), or withdraws that ask (`watch`) | `plan`, `mode` |
| `reply_to_comment` | Answers a comment and marks it answered | `plan`, `comment_id`, `text`, `outcome` |
| `update_run` | Optional. Draws a custom live diagram over the plan's workflow (`update` with `graph`), or starts and stops the run by hand | `plan`, `action` (`start`, `update`, or `stop`), `step`, `detail`, `graph` |
| `close_plan` | Takes the plan off the service | `plan` |

The account server is already signed in as the person's account.

### When the tools are missing

Ask the person to add the account server to this agent once. It takes a minute, and there is no key to paste:

| Agent | How |
|---|---|
| Claude (web, desktop, mobile) | Settings, then Connectors, then Add custom connector, with the URL `https://plan.logspace.qzz.io/mcp` |
| Claude Code | `claude mcp add --transport http --scope user living-plan https://plan.logspace.qzz.io/mcp`, then `/mcp`, pick `living-plan`, and Authenticate |
| Codex | `codex mcp add living-plan --url https://plan.logspace.qzz.io/mcp`, then `codex mcp login living-plan` |
| Gemini CLI | `gemini mcp add --transport http --scope user living-plan https://plan.logspace.qzz.io/mcp`, then `/mcp auth living-plan` |
| Cursor, VS Code, Windsurf, others | Add `https://plan.logspace.qzz.io/mcp` as a streamable HTTP server |

The first connection opens a Living Plan page. The person signs in, or chooses Sign up instead (free, no email confirmation), then chooses Allow. The steps for every agent are also on the dashboard, under Settings, then Agents. Most agents load a new MCP server only in a new session, so tell the person to start one.

Use the server on this computer instead when the person wants nothing to leave the computer, is offline, or declines an account. The Living Plan Mac app starts it, so the person opens the app when you cannot connect. On Linux and Windows, use the account server. Claude's own connectors cannot reach the server on this computer.

## When to use

- Show current status as phases, not a chat wall.
- Block on one choice, form, question set, or approve/deny gate.
- Get an explicit Approve / Deny / Iterate on the plan.
- Show the expected workflow before a run, then stream the live diagram while you implement.
- Show source the human should read, or a hunk of what changed, inside the plan.

Skip when the change is a single obvious step, the user asked for plain prose, or no one can open the URL.

## Loop

1. Write the plan in a `.plan.md` file: title, short summary, `project` (the repository or product name, the same in every plan of it), phases, a `<workflow>` component, then only the interactions you need now. The workflow component is required. It is the execution path. Schemas are in [primitives.md](primitives.md). Without this skill's files at hand, call `plan_format` once: it returns the same reference and an example plan.
2. Publish: `serve_plan`. It checks the plan first. A plan with an error is refused and nothing is published: fix what it reports and call it again. Otherwise it returns the plan `id`, the page `url`, and the `mode`. Give the person the URL, and open it for them the first time (see Opening the page).
   - **Account server:** the first call has no `plan`. Keep the returned `id` for every later call. Each time you change the file, call `serve_plan` again with that `id` and the whole new `source`; that is what updates the page.
   - **This computer:** pass the file's absolute path. The page follows the file when you save it, so one `serve_plan` is enough. Call it again after a larger edit to check the file.
3. Listen: call `wait_for_events` with the plan. It returns `{ "events": [...], "mode", "timedOut" }` as soon as the person submits something, or an empty list after `timeout_seconds`. An empty list means nothing arrived yet. Call it again every time it returns, until the work is finished. While it waits, the page shows the agent connected. Your MCP client may limit how long a tool call can run; if a call times out, pass a smaller `timeout_seconds`. A cancelled call loses nothing: what arrived stays queued for the next one. If your client supports MCP tasks, the call returns at once as a task and your client polls it, so you are not blocked while the person reads; the result is the same when it arrives.
4. Handle each event. An event is `{ "event", "id", "seq", "data" }`:
   - `comment`: `data` has `id`, `partId`, `kind`, `excerpt`, and `text`. The page already shows it in progress. Do the work, then `reply_to_comment` (see Answering a comment).
   - `interaction`: the answer to a choice, form, questions block, or approve gate. An approve gate has `approved` on `data`.
   - `review`: the verdict on the whole plan, with `decision` `approve`, `deny`, or `iterate`. See step 5.
   - `edit`: the person changed the plan in the page editor and applied it. On the account server, `data` carries their new source: write it into your file before anything else, because `serve_plan` refuses while an edit you have not received is waiting. On this computer, the file already has their version; read it again before your next write.
5. Ask for a verdict with `set_mode` `review`, then keep calling `wait_for_events`. The page shows Approve, Deny, and Iterate, and the answer arrives as a `review` event.
   - **approve**: go to step 6. The page is back in watch mode.
   - **iterate**: change the plan, publish it, reply to the comments that came with it, then `set_mode` `review` again. The page counts the rounds.
   - **deny**: stop the work. Call `wait_for_events` once more so a comment that came with the denial is not left pending.
   - `set_mode` `review` is refused while the person's last verdict has not reached you. Call `wait_for_events` to read it, handle it, then switch again.
6. Do the work, one phase at a time, and update the plan at every checkpoint (see Keep the plan current). For each phase, in this order:
   1. Set the phase to `status="active"` and publish. Do this before you start its work.
   2. Do the work of that phase. When something in the table below happens, publish it then, not later.
   3. Set the phase to `done`, or to `failed` or `blocked` with the reason in its body, and publish.
   4. Collect what the person sent: call `wait_for_events`. When you have more work to do and the call blocks you, pass `timeout_seconds` 5. Handle each event, then start the next phase.

   After an approve verdict, or an approve gate answered yes, the run follows these statuses. The approval alone starts nothing. Your first publish after it that has a phase past `pending` starts the run, and the page shows Executing. Until then the person can still answer and comment. When every workflow step is done the run ends and the page shows Completed. A failed step ends it and shows Stopped, also when another phase is `active`. Set that phase back to `active` to try it again, or change or remove it when you continue another way. A `blocked` step does not end the run. While the run is on, the page refuses new answers, comments, and verdicts; `reply_to_comment` still works. To ask the person something then, see Ask the person during a run.
   - The plan's own steps are enough for most runs. To show more, such as parallel jobs or retries you find during the work, call `update_run` with `action` `update` and a `graph`. Its nodes are `{ id, label, detail, status, ref }` and its edges `{ from, to, label, fromSide, toSide }`. A node with a workflow step's id updates that step, and a new id adds a step beside the workflow. Each `graph` replaces the last one you sent. Send `{ "nodes": [] }` to remove the steps you added when they are no longer true, because one left `failed` or `active` also counts in the next run. A step from the plan never moves back: to show one `failed` or `blocked`, set its phase status in the plan.
   - `update_run` `start` runs a plan that had no approval, and `stop` ends a run by hand. After a `stop`, the plan does not start the run again until the next approval.
7. When the work is finished, publish the final state first: every phase `done` or `failed`, every checklist line up to date, and the result in the text. Then stop calling `wait_for_events`. Call `close_plan` when the plan should leave the service. On the account server it stays in the dashboard history, and `serve_plan` with its id opens it again.

## Keep the plan current

The person follows your work on the page. The page does not see your work: it shows only what you publish. A phase that you finished but did not publish looks unfinished to the person. So publishing is part of each step, not a task for the end.

**How to publish.** Change the plan file, then:

- **Account server:** call `serve_plan` with the plan `id` and the whole new `source`. A changed file does nothing until you make this call.
- **This computer:** save the file. The page follows it. Call `serve_plan` after a larger edit, because it reports an error in the plan.

**When to publish.** Each row is a checkpoint. Publish when it happens, before you do anything else:

| When | Change in the plan |
|---|---|
| You start a step | Its phase is `active`. Only one phase is `active` |
| You finish a step | Its phase is `done`, and its body has the result in one line: what changed, a link, a test count |
| A step waits for the person or for something else | Its phase is `blocked`, and its body says what it waits for. For an answer on the page, see Ask the person during a run |
| A step fails and you stop trying | Its phase is `failed`, and its body says why. This ends the run |
| You finish a checklist line | That `<item>` has `done="true"` |
| The work needs a new step, or a step is not needed or changes | Add, remove, or change the phase **and** its line and edges in `<workflow>` |
| The person answers, comments, or tells you something in the chat that changes the plan | The plan text says what was decided |
| You learn something that changes the scope, a risk, or the approach | The phase body or a `<callout>` says it |

Keep the `id` of every phase, interaction, and workflow step when you update. Do not publish only to say that you are still working.

**Before you start the next step, before you ask the person something, and before you say that the work is done**, check that the page matches the real state of the work: no finished phase still `active`, no started phase still `pending`, no decision missing. If it does not match, publish first.

If you track the work in a to-do list also, update the plan each time you update that list. After a resume or a summary of a long conversation, read your plan file, correct its statuses, and publish before you continue.

### Ask the person during a run

A run locks the page, and a `blocked` phase does not unlock it. If you only mark the phase `blocked` and wait, the person cannot answer. When no run is on, for example because nobody approved the plan, ask without these steps: a `start` would lock the page. During a run, do this:

1. Call `update_run` with `action` `stop`. The page accepts answers, comments, and verdicts again.
2. Publish the question as an interaction, with the phase `blocked`. Then call `wait_for_events` until the answer arrives.
3. Put the decision in the plan, set the phase back to `active`, and publish.
4. Call `update_run` with `action` `start`. The plan does not start the run again by itself after a `stop`. Only a new approval does that.

When the person answers in the chat instead, you do not need to stop the run.

## Answering a comment

`wait_for_events` returns the comment, and the page shows it in progress right away: a part comment shows the Addressing spinner, and a minibar message (`kind` `message`, or `partId` `review:message`) shows Working. Answer it with `reply_to_comment`, passing the comment's `id` from `data` as `comment_id` and your answer as `text`.

That writes your reply and marks the comment answered. A minibar message shows the reply on the tray and Implemented. A part comment shows it in its thread and says Addressed. Write the reply even when you also change the plan. It works while a run is on.

- `outcome` `errored` or `issues` records that the change failed or had problems. The default is `implemented`.
- `outcome` `open` writes the reply and leaves the comment open, for a question back to the person or an update on a long change. Reply again with another outcome when you are done.

## Opening the page

Open the page on the person's computer two times only: when you publish a new plan, and when the person asks to see it. You open it. Do not ask the person to open it. The page opens in the Living Plan desktop app when it is installed and knows the host. When the app is not installed, it opens in the installed Living Plan web app, or in a browser tab.

| When | Account server | This computer |
|---|---|---|
| New plan (first `serve_plan`) | Open it (steps below) | `serve_plan` opens it. `opened` says where: `app`, `web-app`, or `browser` |
| The person asks to see it | Open it (steps below) | Open it (steps below) |
| You publish a change, or resume | Do not open it. The open page follows | Do not open it. The open page follows |

To open the page, use the first step that works:

1. On macOS: open the desktop app link. Use `living-plan://cloud/plans/<id>` for an account plan and `living-plan://plans/<id>` for a plan on this computer. `<id>` is the last part of the page URL.

   ```sh
   open "living-plan://cloud/plans/<id>"
   ```

   `open` exits with a non-zero code when the desktop app is not installed. Then go to step 2.

2. Open a browser tab: `open <url>` on macOS, `xdg-open <url>` on Linux, `explorer "<url>"` on Windows (ignore its exit code).

- Tell the person where the page opened: the Living Plan app, the web app, or a browser tab.
- Skip all steps when you run where the person cannot see the screen: a cloud agent, a container, a VM, or a remote session. Give the URL only.

## Resuming

The person opens the plan page once. After that, the tab they have follows the plan, the mode, and the workflow on its own. Do not ask them to reload.

- **Account server:** keep the plan id with the plan, for example in your notes or the task. On a resume, call `serve_plan` with that id and the current source. It reopens a closed plan. Then call `wait_for_events`: answers and comments sent while you were away are waiting there. A plan id this account does not have is refused with "No plan with that id on this account."; serve it again without an id to publish it as a new plan.
- **This computer:** call `serve_plan` with the same path. The plan keeps its URL, and the page opens only the first time this computer sees it.
- Give the person the URL again in case their tab was closed. Open it again only when they ask (see Opening the page).

## Primitives

Each structured block is an MDX component. The component name is the type. Give every interactive block a stable `id` and do not rename it mid-run. A component may contain another component. `{% tags %}` and a fence whose language is the type (`phase`, `choice`, and the rest) are rejected. Do not write those.

- `<phase>` — step in the timeline. `status`: `pending` \| `active` \| `blocked` \| `done` \| `failed`. One `active` phase at a time.
- `<callout>` — `kind`: `note` \| `tip` \| `risk` \| `decision` \| `warning`.
- `<choice>` with `<option>` children — human picks one option. The page shows each option as a radio choice card (label, description, and a radio). Choosing one posts the response, and a refresh restores that option. Picking another option replaces the answer and sends a new event. Multi-select stays a `checkbox` field. Response: `{ kind, id, optionId, label }`.
- `<form>` with `<field>` children — type `text` \| `number` \| `textarea` \| `select` \| `checkbox` \| `stepper`. A `checkbox` field with `options` saves an array of the checked option strings. One box with no `options` saves `"true"` or `"false"`. A `stepper` saves a number. A form whose fields are only checkboxes and steppers posts on each toggle or step and has no Submit button. A form with a text, number, textarea, or select field keeps Submit; after submit, Edit unlocks it and submitting again replaces the stored values. Response: `{ kind, id, values }`. The `<checklist>` block is not this field.
- `<questions>` with `<item>` children — one free-text item per question. Response: `{ kind, id, answers }`. Answer keys are item indexes `"0"`, `"1"`.
- `<approve>` — yes/no plus optional note. Response: `{ kind, id, approved, note? }`.
- `<checklist>` — definition of done. You set `done="true"` on an item when that line is finished, or `status="active"` (`pending`, `active`, `blocked`, `done`, `failed`) while you work on it. The page shows a filled check for a finished line, a progress ring for the active line, and an empty ring for a line still to do, with a `done/total` count. The line text stays. The human does not toggle it and does not submit it.
- Document blocks show data inside the prose, each with its own look: `<FileTree>` with `<File path change>` for the files a change touches, `<Endpoint>` with `<Param>`, `<Request>`, and `<Response>` for an API contract, `<DataModel>` with `<Entity>`, `<Attr>`, and `<Relation>` for a schema, `<JsonView>` around a `json` fence, `<AnnotatedCode>` with `<Note lines>` for a code walkthrough, `<Tabs>`/`<Tab>`, `<Compare>`/`<Pane>`, `<Update health by date>` for a status note, `<Properties>`/`<Prop>`, and `<Path>` inline. They are not plan entries: no `id`, no events. Prefer them to a paragraph that lists files, routes, or fields. See [primitives.md](primitives.md#document-blocks).
- The human can edit any block on the page. Put `locked` on a block the human should not change. Forms and questions are locked unless `locked="false"`. `<option recommended>` marks the option you suggest.
- `<workflow>` — required. This component is the execution path. Its body is one line per step with the columns `id | label | ref | detail`, then `--`, then one `from -> to` line per edge. Do not write a header row. The Workflow tab draws it before the run, and the live run follows it.
- `<Box>`, `<HStack>`, `<VStack>`, `<Stack>`, `<Row>`, `<ResponsiveStack>` arrange children. They are not plan entries. In a plan that contains `<DataTable>`, `<Row>` is a table row. Use `<HStack>` for a horizontal arrangement in that plan.
- `<Chip>` and `<Pill tone="success|warning|danger|neutral">` are short labels. They are not plan entries. Use them in a phase, a callout, or a table cell. Omit `tone` for a neutral pill.
- `<Mermaid>`, `<BarChart>`, and `<LineChart>` draw figures. A `mermaid` fence, a language fence, and a `diff` fence still render in the markdown.
- `<DataTable>` pages at 100 rows, ten per page, and stays off below that. `search` and `sort` on a `<Column>` are off until you set them. One column marked `filter` gets a state select. A pipe table is still a plain markdown table.

```mdx
<DataTable label="Operations">
<Column id="route" header="Route" search sort />
<Column id="state" header="State" filter sort />
<Column id="owner" header="Owner" />
<Column id="checks" header="Checks" />
<Row>
<Cell>GET /health</Cell>
<Cell value="succeeded"><Pill tone="success">succeeded</Pill></Cell>
<Cell><Chip>gateway</Chip></Cell>
<Cell value="checked">
<Checkbox checked />
<ul>
<li>lease</li>
<li>retry</li>
</ul>
</Cell>
</Row>
</DataTable>
```

`search` on a column includes that column in the search field. The field is hidden when no column sets `search`. `sort` on a column adds a header button for that column. `value` is the sort key and the state-filter key. The visible text is searched too, and only in columns marked `search`. A cell can hold a `<Chip>`, a `<Pill>`, a markdown list, `<Checkbox checked />`, a `<field type="checkbox">`, or any other plan component. `<Checkbox>` is the same control a form checkbox uses. In a cell it shows a state. It posts a response only when it sits inside `<form>`. `<Cell wrap>` breaks that cell onto more than one line. `<Cell wrap="40%">` wraps it inside 40% of the table. `<Column wrap>` does that for every cell in the column, and `<DataTable wrap>` for every cell in the table. Under those two, a cell with less than 20 characters of text stays on one line, and `wrap={false}` on a column or a cell keeps it on one line. A cell without `wrap` stays on one line, and the table still scrolls sideways when those columns do not fit. Put `wrap` on a column that holds sentences, or on the table, so the reader does not scroll sideways. `<Checkbox>`, `<Column>`, `<Row>`, and `<Cell>` load with `<DataTable>`. See [primitives.md](primitives.md).

A pipe table is a different table. It renders as a markdown table. Cell text wraps between words to fit the column. Inline code stays on one line, and a word is never split, so a table with long code or many columns still scrolls sideways. It does not sort, search, or page. `:---`, `---:`, and `:---:` align a column left, right, and center. Inline code, emphasis, and links inside a cell still render.

Use the same node id as the plan block id so a click jumps to that section. A self-loop (`from` and `to` are the same id) is drawn as an arc. To close a loop with another card, set sides on the return edge (`from -> to @ bottom>bottom`). Live graph nodes use `id`, `label`, optional `detail`, `status` (`pending` \| `active` \| `blocked` \| `done` \| `failed`), and optional `x` / `y`. Edges are `{ from, to }` plus optional `label`, `fromSide`, and `toSide`.

Copy-paste schemas and response examples: [primitives.md](primitives.md).

## Page

You do not author these as components. The human changes page width and code wrapping on the Settings tab. Those choices are saved in `live-plan.config.json` beside the plan, under `theme`.

### Page width

Settings offers Default, Wide, and Full. Plan, Workflow, and Settings share that column.

| `theme.pageWidth` | Column |
|---|---|
| `default` | 720px |
| `wide` | 1120px |
| `full` | the available width |

A saved `narrow` opens as default. A legacy `fullWidth: true` opens as wide. Cards, prose, and code stay inside the column. A markdown table or a data table scrolls sideways when its columns do not fit.

### Contents

The page lists the plan's sections and the Workflow page. On a wide enough window that list sits in the gutter to the left of the column and stays there while the page scrolls. It does not change the column width. On a smaller window it is hidden, and a floating Contents button opens it as a sidebar. Full width keeps that sidebar: the list does not dock beside a full column. Default docks once the window is at least 1224px wide. Wide docks at 1624px.

A section link scrolls to that part. A Workflow link opens the Workflow tab. A workflow step link opens that step.

A phase is listed from its title. A choice, form, questions block, or approve gate is listed from its prompt. A callout or a checklist is listed only when you set `id`. Markdown headings in the plan, and headings inside a phase, callout, or approve body, are listed too.

Each row carries a mark for the entry, drawn in a small rounded square. A phase mark follows `status`: an open circle for pending, a progress ring for active, a check for done, a pause for blocked, and an x for failed. A workflow step that points at a phase uses that phase's mark, and it updates when the phase or the live run changes. Choices, forms, questions, approvals, checklists, callouts, and Workflow have their own marks. A heading has no square, and its label lines up with the other rows.

### File version

Hover or click the logo to open the description card. Clicking it again closes it. The card shows the summary, the mode, the agent, and the current file version, such as `v1` (read as `Version · v1`). That number is the latest saved copy of this plan file. It goes up when the hosted file changes. The card does not list older copies and it does not restore one. Keep editing the same file.

### Code wrap

Settings has Wrap text in code. Off, which is the start, long lines in a source fence or a diff scroll sideways. On, those lines wrap, in light and dark. A mermaid figure is unchanged. The value is `theme.wrapCode`.

## Rules

- One plan file per task. Keep it, and change it in place.
- Publish at every checkpoint: a step starts, ends, or is blocked, or the plan changes (see Keep the plan current). On the account server that is `serve_plan` with the plan id and the whole source; on this computer, saving the file is enough.
- Add an interaction only if you need the answer before you continue, or the human must answer it inside a review.
- Call `wait_for_events` again every time it returns, and handle what it returned first. Keep listening until the work is finished.
- Take an `edit` event into your file before your next change. The person's edit wins.
- Answer every comment with `reply_to_comment`. The page shows your answer and marks it answered only after that.
- Mark a phase `active` before you start its work, and `done`, `failed`, or `blocked` before you start the next one. Do not save updates for the end. After an approval, the run starts and ends from those statuses.
- Ask for a verdict only while no run is on. Finish the run first, or stop it (see Ask the person during a run).
- Open the page for a new plan and when the person asks. Do not open it to show a change (see Opening the page).
- Prefer the account server. When its tools are missing, help the person add it (see Connect) before you fall back to the server on this computer.
- Phase and callout bodies support headings, lists, pipe tables, fenced code, bold, italic, and inline code. The row under a table header is `| --- |`. `:---`, `---:`, and `:---:` align that column. A blank line ends the table. Cell text wraps between words to fit the column. Inline code stays on one line, and a word is never split, so a table with long code or many columns still scrolls sideways.
- A mermaid fence, or a `<Mermaid>` component, draws a figure in the plan text. Put it in the plan markdown, or inside a phase, callout, or approve component.
- Include one `<workflow>` component. `serve_plan` refuses a plan without it.

## Showing code

Put the fence in the plan markdown, or inside a phase, callout, or approve component. `mermaid` is a figure. Entry types (`phase`, `callout`, `choice`, and the rest) are MDX components, not code fences. A `workflow` fence is allowed only as the structured body inside `<workflow>`.

Use a **language fence** when the human should read the code as it stands. Name the syntax (`ts`, `python`, `bash`, `json`). The block is highlighted and numbered from 1. Add `start=40` after the language when the snippet is a slice of a larger file and a note should point at those real lines. `start=` applies only to source, not to a diff.

Use a **diff fence** when the human should see what changed or what you propose to change. Do not paste the whole file for that. Fence language is `diff` or `patch`.

```diff
--- a/gate.ts
+++ b/gate.ts
@@ -3,1 +3,3 @@
-  if (await limiter.over(req)) return reply.code(429).send()
+  if (await limiter.over(req)) {
+    return reply.code(429).send()
+  }
```

- `---` and `+++` name the file. The card header uses that name.
- `@@ -oldStart,oldCount +newStart,newCount @@` sets the line numbers.
- A line that starts with `-` counts only toward `oldCount`. A line that starts with `+` counts only toward `newCount`. A line that starts with a space is context and counts toward both.
- Those counts must match the lines you write.
- A hunk with no file headers still renders. Put the language first (`ts diff`) so that hunk is highlighted as that language.

Copy-paste shapes are in [primitives.md](primitives.md).
