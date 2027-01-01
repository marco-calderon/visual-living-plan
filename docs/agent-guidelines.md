# Agent guidelines for Live Plan

Use Live Plan when a human needs a live view of what you are doing, or must answer something before you continue. You own one plan. The human watches its page.

Drive the plan with the tools of the Living Plan MCP server. There is no command to run ([ADR 0059](architecture/decisions/0059-mcp-only.md)).

From this repo, `npm run skills:install` copies [`skills/live-plan/`](../skills/live-plan/SKILL.md) and the other project skills into `~/.agents/skills` (your home directory). Run it again to refresh those copies. Schemas live in [`skills/live-plan/primitives.md`](../skills/live-plan/primitives.md). That skill also describes the page the human sees: Default, Wide, and Full widths, the contents list, the file version on the description card, and the code-wrap setting.

Changing this repository: start with [`docs/context.md`](context.md), [`docs/architecture`](architecture/README.md), and the document design in [`DESIGN.md`](../DESIGN.md). Light and dark use that palette. An accent color does not repaint the page, cards, or body text.

## MCP server

There are two servers with the same tools:

- **Account (hosted):** `https://plan.logspace.qzz.io/mcp`. Plans live on the person's account. `serve_plan` takes the whole plan as `source`; the other tools take the plan id `serve_plan` returned.
- **This computer:** `http://127.0.0.1:9477/mcp`, on the plan service that the Mac app runs. The tools take the plan file's absolute path as `plan`. Open the app before the agent connects.

Add one once as a streamable HTTP server:

```bash
claude mcp add --transport http --scope user living-plan https://plan.logspace.qzz.io/mcp  # Claude Code, account
claude mcp add --transport http --scope user living-plan http://127.0.0.1:9477/mcp         # Claude Code, this computer
```

Claude on the web, desktop, and mobile adds the account server as a custom connector. It cannot reach the server on this computer. Other agents take the same address in their MCP config. The first time, a Living Plan page opens in the browser, and the person chooses Allow. The token lasts an hour and the agent renews it by itself for 30 days. Settings, then Agents (the Agents page on the local dashboard), has the steps for each agent, lists the agents signed in, and signs one out.

| Tool | What it does | Arguments besides `plan` |
|---|---|---|
| `plan_format` | Returns the plan format and an example | takes no `plan` |
| `list_projects` | Returns the projects on the dashboard, with how many plans each has and when it was last used. A project the person made that has no plans yet is in the list too | takes no `plan` |
| `list_plans` | Returns the plans on the dashboard with their steps, for a widget or a summary. See [The answer of list_plans](#the-answer-of-list_plans) | takes no `plan`; `since`, `project`, `limit` (default 30, at most 100) |
| `serve_plan` | Checks the plan and publishes it. A plan with an error is refused | `source` on the account server |
| `wait_for_events` | Returns what the person submitted, or an empty list at the timeout | `timeout_seconds` (default 300, at most 3600) |
| `set_mode` | Asks for a verdict (`review`) or goes back to the status page (`watch`) | `mode` |
| `reply_to_comment` | Writes a reply and marks the comment answered. `outcome: open` keeps it open | `comment_id`, `text`, `outcome` |
| `update_run` | Optional. Draws a custom live diagram over the plan's workflow (`update` with `graph`), or starts and stops the run by hand | `action` (`start`, `update`, or `stop`), `step`, `detail`, `graph` |
| `close_plan` | Drops the plan from the service | none |

The server on this computer opens a new plan's page itself, and `serve_plan` returns `opened` (`app`, `web-app`, or `browser`) when it did. The account server cannot open a page on the person's computer. After the first `serve_plan` of a new plan, and when the person asks to see the page, an agent that runs on that computer opens it: on macOS `open "living-plan://cloud/plans/<id>"`, and `open <url>` when the app is not installed; on Linux `xdg-open <url>`; on Windows `explorer "<url>"` (ignore its exit code). Do not open the page to show a change: the open page follows each publish.

### The answer of list_plans

With `since`, the answer has the plans used at or after that time, and every open plan that has an active step or waits for the person. Send the start of the person's day to get what the dashboard shows under Today, with those open plans too. Without `since`, it has the open plans and those that finished in the last 30 days.

```json
{
  "projects": [{ "name": "garden", "color": "green", "icon": "sprout" }],
  "plans": [
    {
      "id": "0b6c…", "title": "Spring beds", "project": "garden", "url": "https://…/plans/0b6c…/",
      "open": true, "last_used": "2027-01-01T18:20:00.000Z",
      "steps_done": 1, "steps_total": 3, "open_questions": 1,
      "lead": "Waiting for you", "step": "Choose the seeds",
      "steps": [{ "label": "Measure the beds", "status": "done", "asks": false }]
    }
  ],
  "left_out": 0
}
```

- Plans that wait for the person come first, then the last used. `left_out` counts the plans over `limit`.
- `status` of a step is `pending`, `active`, `done`, `failed`, or `blocked`.
- `steps`, `lead`, and `step` are null for a plan whose steps are not saved yet. `steps_done` and `steps_total` count its phases then, as the dashboard does. A plan without steps has an empty list.
- `project` is null for a plan in no project. `url` is null for a plan that finished on this computer, because it has no page there.

## When to use it

- The work has several steps and the human should see which step is active.
- You need a single choice, structured fields, open answers, or an approve/deny gate before continuing.
- You want an explicit Approve / Deny / Iterate on the plan as a whole.
- You want the expected workflow visible before the run, then a live diagram while plan forms stay locked.

Skip it for a one-step change, when the user asked for prose only, or when nobody can open the URL. A wait with no human is a hang.

## Agent loop

1. Write one plan. Title, a short summary, the project, phases, a required `workflow` block (the execution path), then only the interactions you need right now.
2. Call `serve_plan`. When it refuses the plan, fix what it names and call it again. Give the person the page's address.
3. Call `wait_for_events`, again and again. Each call returns `{ "events": [...], "mode", "timedOut" }`. An empty list means nothing arrived yet. While a call waits, the page shows the agent connected. When the client cancels a call, what arrived stays stored for the next one.
4. An `edit` event means the person changed the plan on the page. It carries the new source on the account server. Take it into your plan before you publish again: `serve_plan` refuses while an edit is waiting.
5. A `comment` event has `id`, `partId`, `kind`, `excerpt`, and `text`. The page already shows it in progress. Do the work, then call `reply_to_comment`. Use the outcome `errored` or `issues` when that is the result.
6. For a verdict on the whole plan, call `set_mode` with `review` and wait for the `review` event. On **deny**, stop the work, and wait for events once more so no comment is lost. On **iterate**, change the plan, publish it, answer the comments, and call `set_mode` with `review` again; the round goes up by itself. On **approve**, the plan returns to watch. `set_mode` refuses `review` while the last verdict has not reached an agent.
7. After an approve verdict, or an approve gate answered yes, the run follows the plan. Mark the phase you start `status="active"` and publish: that change makes the page show Executing and locks forms, comments, and review (HTTP 409). The approval alone starts nothing. Mark each phase `done` or `failed` as it finishes, or `blocked` while it waits. A `blocked` phase keeps the run on and the page locked: to ask the person something, call `update_run` with `stop` first, and with `start` after the answer. Every workflow step done ends the run and shows Completed. A failed step ends it and shows Stopped. A phase set back to `active` starts it again.
8. When the work is finished, call `close_plan` if the plan should leave the service.

Changes between two publishes are marked on the page as added, edited, and removed sections.

## Primitives

A plan is optional YAML frontmatter, then markdown, plus MDX components. Every interactive block needs a stable `id`. Do not rename an id after a human may have answered it. A component may contain another component. `{% tags %}` and a fence whose language is an entry type are not plan entries.

| Component | Role | Human input |
|---|---|---|
| `phase` | Timeline step. `status`: `pending`, `active`, `blocked`, `done`, `failed` | No |
| `callout` | Highlight. `kind`: `note`, `tip`, `risk`, `decision`, `warning` | No |
| `choice` | Mutually exclusive options. Each option is an `<option>` | One option |
| `form` | Named `<field>` elements (`text`, `number`, `textarea`, `select`, `checkbox`, `stepper`) | Field values. A `checkbox` with `options` saves the checked strings as an array. A `stepper` saves a number. Checkbox and stepper forms post on each change. Text forms use Submit, then Edit to replace the saved values |
| `questions` | Open questions, one `<item>` per question | One answer per item |
| `approve` | Yes/no gate with an optional note | `approved` plus optional note |
| `checklist` | Definition of done. `<item done="true">` shows a filled check. A line still to do shows an empty ring. This is separate from a checkbox field | No (you update `done`) |
| `workflow` | Required. The execution path. The Workflow tab draws it before the run, and the live run follows it. Node `ref` is the plan block a click jumps to. Nodes and edges are a pipe table inside the component, optionally in a `workflow` fence | No |

Document blocks show data in the prose with their own look: `<FileTree>` and `<File>` for the files a change touches, `<Endpoint>` for an API contract, `<DataModel>` for a schema, `<JsonView>` for a payload, `<AnnotatedCode>` with `<Note>` for a code walkthrough, `<Tabs>`, `<Compare>`, `<Update>` for a status note with a health level, `<Properties>`, and `<Path>` inline. They are not plan entries. Any block can carry `locked`, which keeps the human from editing it; forms and questions are locked unless `locked="false"`.

`Box`, `HStack`, `VStack`, `Stack`, `Row`, and `ResponsiveStack` arrange children. `<Chip>` and `<Pill>` are short labels (`tone` is `success`, `warning`, `danger`, or `neutral`). `<Mermaid>`, `<BarChart>`, and `<LineChart>` draw figures. A mermaid fence does the same as `<Mermaid>`. `<DataTable>` pages at 100 rows. `search` and `sort` on a column are off until set. One `filter` column gets a state select. Cells can hold chips, pills, lists, checkboxes, and other plan components.

Frontmatter fields the parser reads: `title`, `summary`, `project`, `agent`, `mode` (`watch` or `review`). `project` is the repository or product name: the dashboards group plans by it. A leading `#` heading is the title when frontmatter has none.

Full component shapes and the JSON each interaction returns are in [`skills/live-plan/primitives.md`](../skills/live-plan/primitives.md). An authored file is [`examples/rate-limit.plan.md`](../examples/rate-limit.plan.md).

Authoring rules:

- Keep one plan file for the task. Update it in place.
- Update the plan at every checkpoint, not at the end: mark a phase `active` before you start its work, and `done`, `blocked`, or `failed` before you start the next one. Mark exactly one phase `active` while work is underway. Update it also when a step or a decision changes. The full list is in the skill, under [Keep the plan current](../skills/live-plan/SKILL.md#keep-the-plan-current).
- Add an interaction only when you will block on the answer.
- Answer every comment with `reply_to_comment`.
- Prose is connective. Status, risks, and decisions belong in `phase` and `callout` components.
- Phase and callout bodies are markdown: headings, lists, pipe tables, fenced code, `**bold**`, `*italic*`, and `` `code` ``.
- A pipe table renders as a markdown table. The row under the header is a separator such as `| --- |`. `:---`, `---:`, and `:---:` align that column left, right, and center. A blank line ends the table. Cell text wraps between words to fit the column. Inline code stays on one line, and a word is never split, so a table with long code or many columns still scrolls sideways.
- `<Chip>` and `<Pill tone="success">` are labels. `tone` is `success`, `warning`, `danger`, or `neutral`. They work in a phase, a callout, or a table cell.
- A data table is `<DataTable>` with `<Column>`, `<Row>`, and `<Cell>`. `search` and `sort` are off until a column sets them. A column with `search` is included in the search field, and the field stays hidden when no column sets it. A column with `sort` gets a header button. One column with `filter` gets a state select. Pagination shows at 100 rows and stays hidden below that. `value` on a cell is the sort and filter key. `<Cell wrap>` breaks that cell onto more than one line. `<Cell wrap="40%">` wraps it inside 40% of the table. `<Column wrap>` does that for every cell in the column, and `<DataTable wrap>` for every cell in the table. Under those two, a cell with less than 20 characters of text stays on one line, and `wrap={false}` on a column or a cell keeps it on one line. A cell without `wrap` stays on one line, and the table still scrolls sideways when those columns do not fit. Cells can contain `<Chip>`, `<Pill>`, a list, `<Checkbox>`, a checkbox `<field>`, and other plan components.
- Show source the human should read with a language fence (`ts`, `python`, `bash`). It is highlighted and numbered from 1. Add `start=40` after the language when the snippet is a slice of a larger file. Put that fence in the plan markdown or inside a `phase`, `callout`, or `approve` component.
- Show a change with a `diff` or `patch` fence, not the whole file. Write `---` / `+++` file headers and a `@@ -oldStart,oldCount +newStart,newCount @@` hunk. A `-` line counts only as old, a `+` line only as new, and a leading space counts as both. Those counts must match. A hunk without file headers still renders; `ts diff` highlights that hunk as TypeScript. `start=` does not apply to a diff.
- A mermaid fence, or a `<Mermaid>` component, draws a figure in the plan text.
- Include one `workflow` component. `serve_plan` refuses a plan without one.

## Theme / accent color

Humans can change the accent on the Settings tab. The choice is saved to `live-plan.config.json` beside the plan. A plan with no such file starts from the one in `~/.config/living-plan`. The page follows a change to the file. Its shape:

```json
{
  "theme": {
    "accent": "#0f766e"
  }
}
```

## HTTP, to inspect state

The MCP tools cover the whole loop. The page and the tools use these routes under the plan's address, and they help when you debug this repository:

- `GET /api/plan` — parsed plan, `responses`, `pendingInteractionIds`, execution state, planned workflow graph, and `theme`
- `GET /api/events` — browser server-sent events. `hello` comes first on every connection with the mode, review, and run, so a page that reconnects catches up
- `GET /api/search?q=...&version=live|N|all&match=all|any&fuzzy=on|off` — search one plan. The dashboards search every plan with `GET /api/dashboard/search` on this computer and `GET /api/account/search` on the account
- `POST /api/interactions/:id`, `POST /api/comments`, `POST /api/review` — what the person submits (409 while a run is on)
- `GET /api/execution`, and `POST /api/execution/start`, `push`, and `stop` — read a run, or set it by hand
- `GET /api/theme` and `PUT /api/theme` — read or set `{ "accent": "#hex" }`
- `GET /api/logs` — errors, warnings, and logs that are not submissions. The files are in `~/.config/living-plan/logs`
