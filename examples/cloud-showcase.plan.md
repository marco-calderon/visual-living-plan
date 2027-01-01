---
cloudId: 9bdb581c-5d8c-409c-b4d4-91881a173ace
title: Cloud showcase
summary: A tour of a plan published on the hosted service, from sign-in through the live page.
agent: local-cursor
mode: watch
---

# Cloud showcase

This plan is the document. The hosted page is the view. Connect the agent to `https://plan.logspace.qzz.io/mcp` once, then `serve_plan` publishes the plan.

```mermaid
flowchart LR
  file[Plan file] --> tool[serve_plan]
  tool --> host[Hosted service]
  host --> page[Plan page]
  page --> stream[Event stream]
  stream --> tool
```

<workflow id="cloud-path" title="Cloud path">
```workflow
sign-in | Sign in | sign-in | Account session
publish | Publish the plan | publish | serve_plan
follow | Follow the page | follow | wait_for_events
versions | Keep the latest copies | versions | Ten versions
tour | What the page shows | tour
try-next | Try a control | try-next
audience | Who this page is for | audience
notes | A note for the agent | notes
keep-open | Keep the page open | keep-open
shown | Shown on this page | shown
--
sign-in -> publish
publish -> follow
follow -> versions
versions -> tour
tour -> try-next
try-next -> audience
audience -> notes
notes -> keep-open
keep-open -> shown
```
</workflow>

<phase id="sign-in" title="Sign in" status="done">
The first tool call opens a page in the browser. Sign in to the account and choose Allow. The agent stays signed in for 30 days after its last use.

```bash
claude mcp add --transport http --scope user living-plan https://plan.logspace.qzz.io/mcp
```

Settings, then Agents, lists the agents signed in and signs one out.
</phase>

<phase id="publish" title="Publish the plan" status="active">
`serve_plan` checks the plan, publishes it to the account, and returns its https address. The other tools take the plan id it returns.

<HStack gap="sm">
<Pill tone="success">https address</Pill>
<Pill>plan id</Pill>
</HStack>

The next `serve_plan` with that id publishes again. The host keeps the latest ten copies and drops the oldest when an eleventh arrives. The logo card shows the current file version, such as `v1`. It does not list older copies.
</phase>

<phase id="follow" title="Follow the page" status="pending">
`wait_for_events` returns what the person submitted. Call it again each time. What arrives between two calls stays stored for the next one.

After an approval, the run follows the plan: mark the phase you start `active` and publish. Forms and review return HTTP 409 until the last step is done or one fails.

```diff
--- a/examples/cloud-showcase.plan.md
+++ b/examples/cloud-showcase.plan.md
@@ -1,1 +1,1 @@
-<phase id="publish" title="Publish the plan" status="active">
+<phase id="publish" title="Publish the plan" status="done">
```
</phase>

<phase id="versions" title="Keep the latest copies" status="pending">
The dashboard links to the current plan and to the version list. A device copy of the open plan stays in the browser. Answers and comments queue while the network is down and send once when it returns. The title bar shows offline, a waiting count, or a failed write.

Settings on the hosted app can link GitHub and Google when that provider email matches the account. A loopback plan does not show that section.
</phase>

<callout id="tour" kind="note" title="What the page shows">
Plan, Workflow, and Settings share one column. Default is 720px, Wide is 1120px, and Full uses the window. Contents sits in the gutter on a wide window and behind a button on a narrow one.

A phase mark follows its status. A choice, form, questions block, or approval is listed from its prompt. A callout or checklist is listed when it has an `id`.
</callout>

<callout id="tiers" kind="tip" title="Plans with an agent listening, by tier">
Free is one plan with an agent listening and two sockets. Pro is ten plans and four sockets. Business is fifty plans and fifty sockets.

<BarChart ariaLabel="Plans with an agent listening, by tier">
Free, 1
Pro, 10
Business, 50
</BarChart>
</callout>

| Tier | Plans with an agent | Sockets |
| --- | ---: | ---: |
| Free | 1 | 2 |
| Pro | 10 | 4 |
| Business | 50 | 50 |

<DataTable label="Tools on the hosted server">
<Column id="command" header="Tool" search sort />
<Column id="role" header="Role" search sort />
<Column id="where" header="Where" filter sort />
<Row>
<Cell>serve_plan</Cell>
<Cell>Check and publish the plan, and return its address</Cell>
<Cell value="host"><Pill tone="success">host</Pill></Cell>
</Row>
<Row>
<Cell>wait_for_events</Cell>
<Cell>Return what the person submitted</Cell>
<Cell value="host"><Pill tone="success">host</Pill></Cell>
</Row>
<Row>
<Cell>reply_to_comment</Cell>
<Cell>Answer a comment</Cell>
<Cell value="host"><Pill tone="success">host</Pill></Cell>
</Row>
<Row>
<Cell>set_mode</Cell>
<Cell>Ask to approve, deny, or iterate on the plan</Cell>
<Cell value="host"><Pill tone="success">host</Pill></Cell>
</Row>
<Row>
<Cell>Mac app</Cell>
<Cell>Runs the same tools for plans on this computer</Cell>
<Cell value="machine"><Pill>machine</Pill></Cell>
</Row>
</DataTable>

<choice id="try-next" prompt="Which control should we walk through next?">
<option id="workflow" label="Workflow tab">
Open the graph and follow a step back to its section.
</option>
<option id="comment" label="A comment">
Leave a note on a section. The agent answers it with reply_to_comment.
</option>
<option id="review" label="Review">
Switch the page to Approve, Deny, or Iterate.
</option>
</choice>

<form id="audience" prompt="Who is this page for?">
<field name="name" label="Name" type="text" required="true" placeholder="Your name" />
<field name="role" label="Role" type="select" required="true" default="author" options="author, reviewer, observer" />
<field name="plans" label="Plans to keep open" type="stepper" default="1" min="1" max="10" step="1" />
</form>

<questions id="notes" prompt="Anything the agent should remember about this showcase?">
<item>
What should the next edit to this plan make easier to see?
</item>
</questions>

<approve id="keep-open" prompt="Keep this showcase open on the hosted service?">
An approval leaves the page in the status view. A denial stops the tour. The agent keeps its copy either way.
</approve>

<checklist id="shown" title="Shown on this page">
<item done="true">Sign-in and publishing</item>
<item done="true">A workflow that points at these sections</item>
<item done="true">Phases, callouts, a chart, and both kinds of table</item>
<item done="false">A choice, a form, a question, and an approval answered on the page</item>
</checklist>
