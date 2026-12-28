# Live Plan primitives

Author each entry as an MDX component. The component name is the entry type (`phase`, `callout`, `choice`, `form`, `questions`, `approve`, `checklist`, `workflow`). Anything outside those components is markdown. A pipe table in that markdown renders as a markdown table: cell text wraps between words to fit the column, and the table scrolls sideways only when it still does not fit. A `<DataTable>` is a separate table. A task list (`- [ ]`, `- [x]`) shows a box per item, checked for `[x]`. The person cannot tick it; you change the file. Use `<checklist>` for the plan's definition of done. A mermaid fence draws a figure. Any other fence is highlighted source.

A component can contain another component. A callout can contain a choice.

`{% tags %}` are not plan entries. A fence whose language is an entry type (` ```phase `, and the rest) is not a plan entry. `check` rejects both.

Put short fields on the component (`id`, `title`, `status`, `prompt`). A workflow graph is a pipe table in the component body. That table may sit in a `workflow` fence inside `<workflow>`. It is the execution path, not an entry by itself.

Every plan includes one `workflow` component. That block is the execution path.

Each answer reaches you as an event: from the `wait_for_events` MCP tool, or from `live-plan events` on the command line. The response shapes are below.

The page uses the document design in [DESIGN.md](../../DESIGN.md). Light and dark share that system. An accent color tints swatches and node highlights. It does not repaint the canvas, cards, or body text.

## Frontmatter

```yaml
---
title: Rate limiting rollout
summary: One sentence a person can scan.
project: api-gateway
agent: local-cursor
mode: watch
---
```

`mode` is `watch` or `review`. `set_mode` (or `live-plan mode`) switches the page; frontmatter `mode` is only recorded on the parsed plan.

`project` is the repository or product the plan belongs to. The dashboards list plans in one section per project, so use the same name in every plan of one project. Capitals do not matter, and a name has at most 60 characters. A plan without one goes under its Git repository on the local service, and under "No project" on an account. The person can move a plan to another project on the dashboard, and that choice wins over this field.

## phase

Status timeline. Use one block per major step. Set exactly one phase to `active` while work is underway.

`status`: `pending` | `active` | `blocked` | `done` | `failed`. Unknown values become `pending`.

`id` defaults to a slug of `title`.

```mdx
<phase id="implement" title="Implement gateway middleware" status="active">
Wire the limiter into the request path. Default the flag to off.
</phase>
```

## callout

`kind`: `note` | `tip` | `risk` | `decision` | `warning`. Unknown values become `note`.

```mdx
<callout kind="risk" title="Redis dependency">
A Redis outage must not take down the API.
</callout>
```

### Card icons

`callout`, `choice`, `form`, `questions`, and `approve` take an optional `icon`. The icon sits in an outlined square at the top left of the card, and the card label follows it in capitals. A callout tints the square by `kind`. Without `icon`, or with an unknown name, the card shows its plain label.

`icon`: `alert` | `branch` | `bug` | `check` | `clock` | `database` | `decision` | `file` | `flag` | `globe` | `help` | `idea` | `info` | `key` | `list` | `lock` | `message` | `package` | `rocket` | `server` | `shield` | `sparkles` | `users` | `wrench` | `zap`.

An optional `color` tints the square instead, and wins over a callout's `kind` tint. Without `icon` it does nothing. An unknown name keeps the card's own tint.

`color`: `blue` | `green` | `orange` | `red` | `pink` | `purple`.

```mdx
<callout kind="risk" title="Redis dependency" icon="alert">
A Redis outage must not take down the API.
</callout>

<approve id="launch" prompt="Ship on Friday?" icon="rocket" color="purple">
Approve when the release checks pass.
</approve>
```

## choice

The human picks one option. `wait` prints:

```json
{ "kind": "choice", "id": "fail-mode", "optionId": "open", "label": "Fail open" }
```

```mdx
<choice id="fail-mode" prompt="If Redis is unreachable, how should the limiter behave?">
<option id="open" label="Fail open">
Allow traffic if Redis is down.
</option>
<option id="closed" label="Fail closed">
Reject traffic if Redis is down.
</option>
</choice>
```

Give every option an `id`. The option body is the description. A bare `recommended` on an option marks the one you suggest with a Recommended label. It does not pick it for the human, and the event is the same. The page shows each option as a radio choice card. One selection posts the response above and is restored after a refresh. Picking another option posts again and replaces the answer, so the agent receives a new `choice` event. The choice locks only while execution is active. A checkbox field is a different control: it can select several values.

## form

Each `<field>` has `name`, `label`, and `type`: `text` | `number` | `textarea` | `select` | `checkbox` | `stepper`. Anything else becomes `text`.

`select` needs `options`, a comma-separated string. `checkbox` uses the same `options` string and renders one box per option. The saved value is an array of the checked option strings, in option order. A checkbox field with no `options` is one box; the saved value is `"true"` or `"false"`. `default` for a checkbox group is a comma-separated list of options that start checked. On a single checkbox, `default="true"` starts checked. `default` on any other field is a string. On a number or stepper field it is stored as a number. `placeholder` is optional. `required="true"` or a bare `required` marks the field required. A required checkbox group on a form that uses Submit needs at least one box checked.

`stepper` is a number with decrease and increase buttons. Optional `min`, `max`, and `step` are numbers. `default` is the starting number. The saved value is a number.

A form whose fields are only `checkbox` and `stepper` saves immediately. Checking a box, or pressing decrease or increase, posts to that form's interaction and replaces the stored values. That form has no Submit button. On a checkbox list, the prompt is the card title. When the field `label` matches the prompt, the title is shown once, with the checked count on the right (`2/6`).

A form that includes `text`, `number`, `textarea`, or `select` keeps Submit on the right. After it is submitted, Submit is replaced by Edit. Edit unlocks the fields, including checkbox groups, and submitting again replaces the stored response.

This is not `<checklist>`. Checklist rows are `done` flags in the plan file. A person does not submit them. A checkbox field is a form interaction, saved like text, number, textarea, select, and stepper.

`wait` prints values keyed by `name`. `number` and `stepper` fields come back as numbers. A `checkbox` group comes back as an array of strings. A single checkbox comes back as `"true"` or `"false"`. Other types come back as strings. A later submit for the same id replaces `values`.

A form can sit inside another plan component, such as a callout, a phase, `<Stack>`, or `<Row>`. A field can sit inside a layout component, such as `<VStack>`, inside that form. The response is still the form interaction.

```json
{
  "kind": "form",
  "id": "limits",
  "values": { "max_rps": 120, "window_s": 60, "rollout": "5", "channels": ["email", "slack"] }
}
```

```mdx
<form id="limits" prompt="Set the initial production limits">
<field name="max_rps" label="Max requests per window" type="number" required="true" default="120" />
<field name="window_s" label="Window seconds" type="number" required="true" default="60" />
<field name="rollout" label="Initial rollout percentage" type="select" required="true" default="5" options="1, 5, 25, 100" />
<field name="channels" label="Alert channels" type="checkbox" options="email, slack, pager" default="email, slack" />
</form>
```

A checkbox list in a row of cards. Each card posts on its own as boxes are checked. There is no Submit button:

```mdx
<Row>
<form id="prod-switch" prompt="Prod switch">
<field name="windows" label="Prod switch" type="checkbox" options="Window 1: budgets live, Window 2: pause the copy" />
</form>
<form id="watch" prompt="Watch">
<field name="checks" label="Watch" type="checkbox" options="Day 1: sample budgets, No unexplained FAILED operation" />
</form>
</Row>
```

A stepper posts when the number changes:

```mdx
<form id="copies" prompt="Copies">
<field name="copies" label="Copies" type="stepper" default="2" min="1" max="8" step="1" />
</form>
```

The same field composed inside a callout:

```mdx
<callout id="access" kind="note" title="Access">
<form id="scopes" prompt="Which scopes should this key have?">
<VStack>
<field name="scopes" label="Scopes" type="checkbox" required="true" options="read, write, admin" />
</VStack>
</form>
</callout>
```

`name` is the key in `values`. Do not rename it after the form is on screen.

## questions

One free-text answer per item. Answer keys are the item index as a string (`"0"`, `"1"`, …), in the order of the `<item>` components.

`wait` prints:

```json
{
  "kind": "questions",
  "id": "rollout-notes",
  "answers": {
    "0": "staging, then production",
    "1": "Extend the existing gateway dashboard"
  }
}
```

```mdx
<questions id="rollout-notes" prompt="Anything else before coding?">
<item>
Which environments should receive the flag first?
</item>
<item>
Is there an existing dashboard to extend?
</item>
</questions>
```

`prompt` is optional. `id` is required in practice so `wait` has a stable target (it otherwise slugs from `prompt` or `"questions"`).

## approve

Yes/no gate. `wait` prints:

```json
{ "kind": "approve", "id": "proceed-implement", "approved": true, "note": "Ship behind the flag" }
```

`note` is omitted when the human leaves it blank.

```mdx
<approve id="proceed-implement" prompt="Proceed with implementation using the answers above?">
Phase statuses in this file will update as the work proceeds.
</approve>
```

## checklist

Not an interaction. You flip `done` as you finish. `done` is true only for `done="true"` or `done={true}`.

The page shows that state as an icon. A finished line is a filled circle with a check, dimmed and struck through. A line still to do is an empty ring. The item text stays beside the icon. The words "done" and "todo" are not printed on the row. The human cannot toggle the icon. This is not a `<field type="checkbox">`.

An item can also say where it stands with `status`: `pending`, `active`, `blocked`, `done`, or `failed`. `status` wins over `done`. An active line shows a progress ring and bold text, a blocked line a ban, a failed line an ×, the same marks a phase uses. Set one line `active` while you work on it.

The title is a small label over the list. Beside it the page counts the done lines (`1/4`) and draws one bar segment per line in that line's state.

```mdx
<checklist title="Done when">
<item done="true">429 + Retry-After covered by tests</item>
<item status="active">Middleware behind a flag</item>
<item status="blocked">Load test in staging</item>
<item>Document the limits</item>
</checklist>
```

## workflow

Required. This component is the execution path. The Workflow tab draws it before the run starts, and the live run follows it. Each node `ref` is the plan block id a click jumps to. `ref` defaults to `id` when that block exists. Give phases, callouts, and checklist items ids when a node should point at them.

`check` exits 1 when this component is missing or has no nodes.

The body is a pipe table. Node lines come first. A line that is only `--` separates nodes from edges. A `workflow` fence may wrap that table. It is not an entry by itself.

```mdx
<workflow id="rollout" title="Expected execution">
```workflow
design | Confirm limiter design | design
implement | Implement gateway middleware | implement | Editing gateway.ts
--
design -> implement
implement -> implement @ right>right | retry
```
</workflow>
```

Node columns are `id | label | ref | detail`. `ref` and `detail` are optional. Write one line per step and no header row. A header row (`id | label | …`), a `---` separator row, and outer pipes (`| a | A |`) are ignored if present.

Edge lines are `from -> to`, optionally `from -> to @ fromSide>toSide`, then `| label`. Sides are `top`, `right`, `bottom`, or `left`. An edge that points at its own node is drawn as an arc.

## Layout

These components only arrange their children. They are not plan entries, and they do not need an `id`.

- `<Box surface="panel" padding="md">` — `surface` is `plain`, `panel`, `soft`, or `inset`. `padding` is `none`, `sm`, `md`, or `lg`.
- `<HStack gap="md">` and `<VStack gap="md">` — `gap` is `xs`, `sm`, `md`, or `lg`. Optional `align`, `justify`, and `wrap`.
- `<Stack gap={16}>` and `<Row gap={16}>` — vertical and horizontal stacks. `gap` is a pixel number. In a plan that contains `<DataTable>`, `<Row>` is a table row, not this stack. Use `<HStack>` there.
- `<ResponsiveStack>` — a row that wraps on a narrow window.

## Labels

`<Chip>` and `<Pill>` are short labels. They are not plan entries, and they do not need an `id`. Use them in prose, a phase, a callout, or a data table cell.

- `<Chip>gateway</Chip>` — a compact label.
- `<Pill tone="success">succeeded</Pill>` — `tone` is `success`, `warning`, `danger`, or `neutral`. Omit `tone` for neutral.

## Figures

`<Mermaid>` takes the diagram as its children, the same source a `mermaid` fence uses.

`<BarChart ariaLabel="Rejects">` and `<LineChart ariaLabel="Latency">` take one `label, value` row per line. `ariaLabel` names the chart for a screen reader. Without it, the chart uses its `title`, or "Bar chart" or "Line chart":

```mdx
<BarChart ariaLabel="Rejects by window">
1s, 12
5s, 40
</BarChart>
```

A mermaid fence in the plan markdown, or inside a phase, callout, or approve component, draws the same kind of figure. A diagram that cannot be parsed stays as source with a short error under it.

## Markdown table

A pipe table in the plan markdown, or inside a phase, callout, or approve body, renders as a table. It is not `<DataTable>`. It does not sort, search, filter, or page.

The row under the header is a separator such as `| --- |`. `:---`, `---:`, and `:---:` align that column left, right, and center. A blank line ends the table. Cell text wraps between words to fit the page column. Inline code stays on one line, and a word is never split. When the columns still do not fit, the table scrolls sideways. Inline code, emphasis, and links inside a cell still render.

```markdown
| Route | State | Owner |
| --- | :---: | --- |
| `GET /health` | succeeded | gateway |
```

## Data table

`<DataTable>` is a data table, not a markdown pipe table. A pipe table still renders as a plain table. `<DataTable>` pages only when the table has 100 or more rows (ten rows per page). Below 100 rows there is no pagination control.

`search` and `sort` are off until a column turns them on. A column with `search` is included in the search field, and the field is hidden when no column sets `search`. A column with `sort` gets a header button that sorts it. Other headers stay plain.

One column may set `filter`. That column gets a select of its values, plus All. If more than one column sets `filter`, the first one is the select.

`value` on `<Cell>` is the sort key and, on the filter column, the select value. Search also matches the visible text, a checkbox's checked state, and a checkbox field's label. Omit `value` to sort and filter by that visible text.

`wrap` on `<Cell>` lets that cell break onto more than one line. `wrap="40%"` or `wrap={40}` wraps it inside 40% of the table, which is that column's share, and the header wraps inside the same share. A cell without `wrap` stays on one line. The table still scrolls sideways when those columns do not fit.

`wrap` on `<Column>` gives that `wrap` to every cell in the column. `wrap` on `<DataTable>` gives it to every column. Use them when a column holds sentences, so the reader does not scroll sideways. Under a column or table `wrap`, a cell with less than 20 characters of text stays on one line at its own width. A column or a cell can set its own `wrap`, and `wrap={false}` keeps it on one line.

A cell's children can be text, a `<Chip>`, a `<Pill>`, a markdown list, `<Checkbox checked />`, a `<field type="checkbox">`, or any other plan component. Chip and pill are the label primitives above.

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

`label` is the accessible name. `placeholder` changes the search field (default `Search`) when a column sets `search`. `<Column header>` is the header label. `<Checkbox checked />` renders the form checkbox control. It does not submit a form unless it sits inside `<form>`. A `<field type="checkbox">` in a cell is that same field. `<Checkbox>`, `<Column>`, `<Row>`, and `<Cell>` are available in a plan that contains `<DataTable>`.

The table body scrolls sideways when the columns are wider than the page column. Search, sort, and the state select apply to the loaded rows. They do not ask the agent for another page of data.

```mdx
<Cell wrap>The gateway retries while the previous worker holds the lease.</Cell>
<Cell wrap="40%">Hourly copy stays in this share of the table.</Cell>
```

```mdx
<DataTable label="Risks" wrap>
<Column id="risk" header="Risk" />
<Column id="state" header="State" />
<Column id="mitigation" header="Mitigation" />
<Row>
<Cell>Two workers copy the same hourly window when the lease clock drifts.</Cell>
<Cell value="open"><Pill tone="warning">open</Pill></Cell>
<Cell>Renew the lease before each retry and compare the window id.</Cell>
</Row>
</DataTable>
```

`<Column id="notes" header="Notes" wrap />` wraps one column the same way.

## Locking a block

The human can edit every block on the page. Add `locked` to a component the human should not change: the page shows no Edit on it, and the editor shows it as written, lets it move, and does not let it change or go away. A form and a questions block are locked by default, because they are questions for the human; `locked="false"` unlocks one.

```mdx
<callout kind="decision" title="Bucket store" locked>
Agreed with the gateway team on 12 November.
</callout>
```

## Document blocks

Data views that sit inside the prose. They are not plan entries: they need no `id`, send no events, and do not join the workflow. Use them in the plan markdown or inside a phase, callout, or approve body. Each one with a frame is a card; Tabs, Compare, and Properties are layout. Every one takes `locked`. Boolean attributes are bare (`pk`), `"true"`, or `{true}`.

A file, an entity, an attribute, an endpoint, and a path take `change`: `added`, `modified`, `deleted`, `renamed`, or `unchanged`. The page shows NEW, MODIFY, DELETE, or RENAME. `added` also accepts `new`, `deleted` accepts `removed`, and `renamed` accepts `moved`.

### FileTree

The files a change touches, as a tree. Folders come from the paths, and a folder that holds only one folder joins it on one row (`src/gateway`). The header counts the files and each kind of change. A folder row folds and unfolds.

```mdx
<FileTree title="Files touched">
<File path="src/gateway/limiter.ts" change="added">Token bucket per API key.</File>
<File path="src/gateway/middleware.ts" change="modified">Calls the limiter first.</File>
<File path="src/gateway/throttle.ts" change="deleted">Replaced by the limiter.</File>
<File path="docs/limits.md" from="docs/rate-limits.md" change="renamed" />
</FileTree>
```

`title` defaults to Files. `File` needs `path`; `change` defaults to `modified`; `from` is the old path of a renamed file. The body is a short note.

### Endpoint

An API contract. It starts folded as one row: method, path, change, the first line of the body, and a lock when `auth` is set. `open` starts it unfolded. Endpoints written one after another share one card.

````mdx
<Endpoint method="POST" path="/api/keys/{keyId}/limit" change="added" auth="API key">
Set the request limit for one key.

<Param name="keyId" in="path" type="string" required>Key to update.</Param>
<Param name="perMinute" in="body" type="integer" required>1–10000.</Param>

<Request>
```json
{ "perMinute": 600 }
```
</Request>

<Response status="200">Limit saved.</Response>
<Response status="404">No key with this id.</Response>
</Endpoint>
````

`method` defaults to GET. `summary` replaces the first line of the body in the folded row. `Param` takes `name`, `in` (`path`, `query`, `header`, `body`, `cookie`), `type`, and `required`. `Request` holds an example, usually a fence. `Response` takes `status`; its body can hold a fence too. A `change` word the page does not know shows as written.

### DataModel

Tables or types with their fields, keys, and links. Each `Entity` folds; `collapsed` starts it folded.

```mdx
<DataModel title="Limiter tables">
<Entity name="rate_limits" change="added">
<Attr name="key_id" type="text" pk fk="api_keys.id" />
<Attr name="per_minute" type="integer" />
<Attr name="updated_at" type="timestamptz" nullable />
</Entity>
<Relation from="api_keys" to="rate_limits" kind="1-1" />
</DataModel>
```

`Attr` takes `name`, `type`, `pk`, `fk` (the table and field it points at), `nullable`, `change`, and an optional note as its body. `Relation` takes `from`, `to`, and `kind` (`1-1`, `1-n`, `n-1`, `n-n`).

### JsonView

A JSON payload as a tree that folds. Put the JSON in a `json` fence: in plain MDX text a `{` starts an expression. Objects and arrays below `depth` start folded. The default, 1, opens the top level and folds what is inside it. JSON that does not parse shows as code with the reason under it.

````mdx
<JsonView title="429 response" depth="1">
```json
{ "error": "rate_limited", "retryAfter": 12, "limit": { "perMinute": 600 } }
```
</JsonView>
````

### AnnotatedCode

One fence with numbered notes on its lines. Each note shows under its last line in the code and again in a list below. `lines` is `42` or `42-44`. Set `start` on `AnnotatedCode`, or `start=` after the fence's language, to number the fence from that line; `lines` uses the same numbers. A note on lines the fence does not have says so in the list.

````mdx
<AnnotatedCode title="src/gateway/middleware.ts" start="40">
```ts
export async function gate(req, reply) {
  const key = req.headers['x-api-key']
  if (await limiter.over(key)) {
    return reply.code(429).send()
  }
}
```
<Note lines="42" label="Before auth">Runs before the session lookup.</Note>
<Note lines="43">The reply carries Retry-After.</Note>
</AnnotatedCode>
````

### Tabs

Several views, one at a time: a walkthrough of three files, or a config per environment. Any blocks go in a tab. Arrow keys move between tabs, and find in page opens a tab that holds the match.

```mdx
<Tabs label="Limiter files">
<Tab label="limiter.ts">The bucket refills every second.</Tab>
<Tab label="limiter.test.ts">Tests cover the 429 path.</Tab>
</Tabs>
```

### Compare

Two or three panes side by side, such as before and after. The panes stack on a narrow screen.

```mdx
<Compare>
<Pane label="Before">Every request reaches the handler.</Pane>
<Pane label="After">Over the limit returns `429`.</Pane>
</Compare>
```

### Update

A dated status note with a health level. Put one at the top of a long plan, or after a phase that changed course. `health` is `on-track`, `at-risk`, or `off-track`. A `date` in `YYYY-MM-DD` form also shows how many days ago it was (today, yesterday, 3d ago); with a time, it shows hours.

```mdx
<Update health="on-track" by="Agent" date="2026-11-13">
The limiter is merged behind a flag. The load test is next.
</Update>
```

### Properties

Labels and values: owner, flag, target date, links. A value can hold a chip or a pill.

```mdx
<Properties>
<Prop label="Owner">Gateway team</Prop>
<Prop label="Flag"><Chip>rate-limit-v2</Chip></Prop>
</Properties>
```

### Path

A file inside a sentence, with an optional change and line range.

```mdx
The gate lives in <Path change="modified" lines="42-58">src/gateway/middleware.ts</Path>.
```

## code

Highlighted source. Use this when the human should read the code as it stands. Use [diff](#diff) when they should see a change.

The fence language is the syntax (`ts`, `python`, `bash`, `json`, and the rest). `mermaid` is a figure, not code.

Put the fence in the plan markdown:

````markdown
```ts
if (!flag.enabled) return next()
```
````

The same fence works inside a phase, callout, or approve component:

````mdx
<phase id="implement" title="Implement gateway middleware" status="active">
The limiter, as it stands:

```ts
if (!flag.enabled) return next()
```
</phase>
````

A fence with no language still renders as code, without a language label. An unknown language stays readable as plain text. Every block shows line numbers, starting at 1, so a note can point at a line.

To number a slice of a larger file, add `start=` after the language. The first line of the fence uses that number, and the following lines count up from there. Omit it to start at 1. Do not put `start=` on a diff.

````markdown
```ts start=40
export function gate(req: Request) {
  return reply.code(429).send()
}
```
````

That block shows lines 40 and 41.

## diff

A change rendered as hunks. Use this when the human should see what changed or what you propose to change. Do not paste the whole file for that.

Fence language is `diff` or `patch`. `start=` does not apply. The `@@` header is the line numbers.

````markdown
```diff
--- a/gate.ts
+++ b/gate.ts
@@ -3,1 +3,3 @@
-  if (await limiter.over(req)) return reply.code(429).send()
+  if (await limiter.over(req)) {
+    return reply.code(429).send()
+  }
```
````

That hunk shows one removed line at line 3 and three added lines at lines 3–5. The card header reads `gate.ts`.

Count the body lines so the `@@` header matches:

- A line starting with `-` counts only toward the old count.
- A line starting with `+` counts only toward the new count.
- A line starting with a space is context and counts toward both.

````markdown
```diff
--- a/gate.ts
+++ b/gate.ts
@@ -2,2 +2,2 @@
   if (!flag.enabled) return next()
-  return next()
+  return reply.code(429).send()
```
````

Old count is 2 (the context line plus the deletion). New count is 2 (the context line plus the addition). The context line begins with a space.

A hunk with no `---` / `+++` headers still renders. Put a language before `diff` so the hunk is highlighted as that language:

````markdown
```ts diff
@@ -3,1 +3,1 @@
-  return next()
+  return reply.code(429).send()
```
````

Put a diff fence in the component body the same way as a source fence.

## review result

A `review` event carries this as its `data`. The `live-plan review` shortcut prints it and exits `0` approve, `1` deny, `2` iterate, `3` timeout:

```json
{
  "decision": "iterate",
  "note": "Drop the 100% rollout option",
  "comments": [],
  "responses": [],
  "iteration": 1
}
```

`responses` is every interaction answered during that server process, in submission order. `iteration` is the review round. It starts at 1 and goes up when review opens again after an iterate verdict.

## comment

`events` prints a comment as one JSON line. `data` is the comment. Answer it with `addressing`, then `reply`, then `address`. Those three commands are in [SKILL.md](SKILL.md). They do not create another `events` line.

```json
{
  "event": "comment",
  "id": "evt_example",
  "seq": 4,
  "data": {
    "id": "cmt_example",
    "partId": "phase:implement/paragraph:1",
    "kind": "paragraph",
    "blockId": "implement",
    "excerpt": "Wire the limiter",
    "text": "Default the flag on in staging.",
    "createdAt": 1761600000000,
    "addressingAt": null,
    "addressedAt": null,
    "replies": []
  }
}
```

A message from the minibar uses `kind` `message` and `partId` `review:message`. The same three commands apply.

| Field | Who writes it | What the page shows |
|---|---|---|
| `addressingAt` | `addressing`. A number while the comment is being reviewed. Empty before that. Iterate sets it on comments that are not yet answered. | Reviewing. A part comment shows the Addressing spinner, and the corner icon switches to that spinner. A minibar message shows Working. |
| `replies[].text` | `reply --text`. Each reply is `{ "id", "text", "createdAt" }`. The id starts with `rpl_`. | The reply text. A minibar message shows it on the tray. Any other comment shows it in that part's thread, labeled Agent. |
| `addressedAt` | `address`. A number when the comment is answered. Clears `addressingAt`. | Answered. A part comment says Addressed and the corner icon clears. |
| `outcome` | `address --outcome`. `implemented` (the default), `errored`, or `issues`. | On a minibar message: Implemented, Errored, or Had issues. A part comment still says Addressed. |

Until `addressingAt` or `addressedAt` is set, a part comment shows Mark addressed and a minibar message shows no state. Until `reply` runs, no reply text is shown.

## execution graph

`execution start` and `execution push` accept `--graph` (preferred) and optional `--scene`.

```json
{
  "nodes": [
    {
      "id": "design",
      "label": "Confirm design",
      "detail": "Fail-open chosen",
      "status": "done",
      "x": 40,
      "y": 80
    },
    {
      "id": "implement",
      "label": "Implement middleware",
      "status": "active",
      "x": 320,
      "y": 80
    }
  ],
  "edges": [
    { "from": "design", "to": "implement" },
    { "from": "implement", "to": "design", "label": "retry", "fromSide": "bottom", "toSide": "bottom" }
  ]
}
```

Node `status`: `pending` | `active` | `blocked` | `done` | `failed`. `detail`, `x`, and `y` are optional. Reuse the plan block id so the live overlay keeps the plan reference. `fromSide` and `toSide` are `top`, `right`, `bottom`, or `left`.

`execution push` keeps the current `step`, `detail`, `graph`, and `scene` when you omit that flag. `execution stop` sets `active` to false and leaves the last graph on screen. Plan interactions stay locked until execution is stopped.

## Page

These are part of the open plan. You do not author them as components.

### Plan header

The plan's first `#` heading gets a small label above it (Living plan, the mode, and the `agent` from the front matter) and a row of facts under it: the active phase and its place (`Phase 2 of 6`), how many phases are done, and how many questions wait for an answer. Keep phase statuses current and these stay true.

### Edit

When the human can edit the plan, the page is the editor. Text opens where it reads with a click. A card under the pointer shows Edit, which opens its own editor where it sits, and every block shows a + under it that opens a new line below it. E edits the block that has focus, and A adds a line below it. Leaving the editor keeps the change on the human's device and shows it on the page; nothing reaches your file until they press Apply changes, which saves a version and sends you an `edit` event. Only the edited block's text changes in the file. A locked block has no Edit. The human sets page width and code wrapping on the Settings tab. Both are saved in `live-plan.config.json` beside the plan:

```json
{
  "theme": {
    "accent": "#0f766e",
    "pageWidth": "default",
    "wrapCode": false
  }
}
```

`pageWidth` is `default`, `wide`, or `full`. `wrapCode` is `true` or `false`. `theme get` prints the saved theme. `theme set` changes `accent` only.

### Page width

| `pageWidth` | Column |
|---|---|
| `default` | 720px. This is the width a new plan uses. |
| `wide` | 1120px |
| `full` | the available width, with no pixel cap |

Plan, Workflow, and Settings share that column. A saved `narrow` opens as `default`. A legacy `fullWidth: true` opens as `wide`. Cards, prose, and code stay inside the column. A markdown table or a `<DataTable>` scrolls sideways when its columns do not fit.

### Contents

The page lists sections and the Workflow page. On a wide enough window the list sits in the gutter to the left of the column and stays there while the page scrolls. It does not change the column width. On a smaller window the list is hidden, and a floating Contents button opens it as a sidebar. Full width keeps that sidebar. Default docks beside the column once the window is at least 1224px wide. Wide docks at 1624px.

A section link scrolls to that part. A Workflow link opens the Workflow tab. A workflow step link opens that step.

A phase is listed from its title. A choice, form, questions block, or approve gate is listed from its prompt. A callout or a checklist is listed only when you set `id`. Markdown headings in the plan, and headings inside a phase, callout, or approve body, are listed too.

Each row has a mark for that entry, in a small rounded square. A phase mark follows `status`: an open circle for pending, a progress ring for active, a check for done, a pause for blocked, and an x for failed. A workflow step that points at a phase uses that phase's mark. It updates when the phase or the live run changes. Choices, forms, questions, approvals, checklists, callouts, and Workflow have their own marks. A heading has no square.

### File version

Hover or click the logo to open the description card. A second click closes it. The card shows the summary, the mode, the agent, and the current file version, such as `v1`. The accessible name is `Version · v1`. The number is the latest saved copy of this plan file. It increases when the hosted file changes. The card does not list older copies and it does not restore one.

### Code wrap

Settings includes Wrap text in code. `wrapCode` starts `false`: long lines in a source fence or a diff scroll sideways. `true` wraps those lines, in light and dark. A mermaid figure does not wrap.
