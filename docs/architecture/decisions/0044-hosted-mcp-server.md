# ADR 0044: The hosted Worker is an MCP server for account plans, and MCP is the first way to connect an agent

- Status: Accepted
- Date: 2026-12-03
- Adds to: [ADR 0043](0043-mcp-server.md) (the same six tools and OAuth server, on the Worker)

## Context

ADR 0043 made the local plan service an MCP server. That server lives on `127.0.0.1`, so it serves only an agent on the same computer, and only plans in the local session. Most agents that would use Living Plan do not run there:

- Claude's custom connectors (web, desktop, and mobile) call MCP servers from Anthropic's servers. They cannot reach a loopback address.
- Cloud agents (Claude Code on the web, Codex cloud, CI jobs) run in containers with no plan service and no browser on this computer.
- The plans people share are on the hosted service already (`serve --cloud`), and the hosted page is where they answer.

The hosted Worker has what the local server lacked: an account. A person signs in with Better Auth, and every plan row has a `user_id`. An agent can sign in as that account with OAuth and act on its plans, the way `live-plan account login` does for the CLI.

The Settings dialog also had no place that told a person how to connect an agent. The Account section had one row about publishing from a terminal.

## Decision

- **`/mcp` on the Worker.** `src/host/mcpHost.ts` answers `/mcp`, `/oauth/*`, and both `/.well-known/` documents before Elysia routes the request. It reuses `createOAuthServer` from `src/mcp/oauthServer.ts` and the SDK's `createMcpHandler` with `responseMode: 'sse'`, as the local server does. The issuer and the resource are the origin the agent called, so production, previews, and `vite dev` each describe themselves.
- **The account is the consent gate.** `oauthServer.ts` takes a `ConsentGate`: who is answering, what the page says the agent connects to, and what it may do. The local gate is a loopback peer. The hosted gate is the Better Auth session:
  - A signed-out person opening `/oauth/authorize` goes to `/login?next=...` and comes back to the consent page after signing in or signing up.
  - The pending consent records the account that opened it. Allow from another account is refused.
  - Allow is refused when the request's `Origin` header names another origin.
  - The issued code and both tokens carry the account id. The token works for that account's plans only.
- **Tables on first use.** `src/host/mcpOAuthStore.ts` keeps clients, token hashes (with the account id), pending consents, and codes in D1, and creates the tables with `CREATE TABLE IF NOT EXISTS` the first time it runs, since Workers Builds does not apply migrations. Codes and pending consents are single use (`DELETE ... RETURNING`). Registration prunes expired rows and unused clients, and an account can have at most 20 consent pages waiting.
- **The same six tools, by plan id and source** (`src/host/mcpTools.ts`). The Worker has no plan file, so:
  - `check_plan` and `serve_plan` take the whole plan as `source`.
  - The first `serve_plan` registers the plan on the account through the same `registerPlanFor` as `POST /api/plans`, and returns the id and the page URL. `serve_plan` with an id publishes a new revision, and opens the plan again if it was closed.
  - `serve_plan` refuses while an `edit` event the agent has not received is waiting, so the agent takes the person's edit before it overwrites the plan.
  - `wait_for_events` opens the plan's agent WebSocket on its Durable Object, so the page shows the agent connected and a free account's listening limit applies. It returns a burst together, acks what it returns, and leaves events queued when the call is cancelled. It sends a progress notification every 15 seconds.
  - Every tool that takes an id checks the plan's `user_id` against the token's account. Another account's plan reads as no plan.
  - `check_plan` uses `src/planCheckSource.ts`, which builds the expected workflow without ELK, since ELK cannot load in workerd.
- **CORS on the API routes.** `/mcp`, the discovery documents, and the register, token, and revoke endpoints answer any origin: every call carries a bearer token or a PKCE code, never a cookie. The consent page has no CORS.
- **Settings, then Agents.** A new section in the hosted Settings dialog (`src/settings/AgentsSection.tsx`) puts the MCP server first, marked recommended: the server URL, steps for Claude, Claude Code, Codex, Cursor, VS Code, Gemini CLI, Windsurf, and any other client, the agents signed in to the account with Sign out (`/api/account/agents`), and the command line second. The local plan page's Settings tab shows the same steps for the local server (`src/mcpAgentsHtml.ts`); both come from `src/mcpHarnesses.ts`. The local tab leaves out Claude, which cannot reach it.
- **`live-plan mcp` names both.** When the terminal is signed in to an account, it prints the account's server first, then the local one. `--json` adds `cloudUrl`.

## Consequences

- An agent anywhere, including Claude's connectors and cloud agents, can drive plans on an account with tool calls and no CLI. The person allows it once in the browser where they are signed in.
- The agent keeps the plan text. It sends the whole source on each `serve_plan` and takes the person's edits from `edit` events. A plan over the source size limit cannot be served this way.
- The CLI stays the second way: for an agent without MCP, and for `execution`, `search`, and `theme`.
- Signing an agent out is per account on the host (Settings, then Agents) and per computer locally (`live-plan mcp revoke`).
- An account that is deleted invalidates its tokens: the next call gets 401.
- Code the Worker imports must stay free of `node:` modules and ELK. `src/submissionEvent.ts` and `src/planCheckSource.ts` were split out for that.

## Addendum, 2.34.1: MCP leads, and the format comes from the server

- **`plan_format` on both servers** (`src/mcp/planFormatTool.ts`). It takes no arguments and returns the plan format: a short guide, `skills/live-plan/primitives.md`, and `examples/rate-limit.plan.md`. An agent connected only through MCP, such as a Claude connector or a cloud agent, has no skill files, and the server instructions now tell it to call `plan_format` first. The text is a generated module (`src/planFormat.generated.ts`, `bun run build:plan-format`) so the Worker carries it without reading files; a test fails when it falls behind the skill.
- **The live-plan skill leads with MCP.** Its description, Connect, Loop, Answering a comment, Resuming, and Rules use the tools. It tells an agent without the tools how to help the person add the account server, and says the account server needs no `account login` or `serve --cloud`. The CLI is the skill's last section, for an agent without MCP and for `search`, `execution push --graph`, and `theme`, which have no tool.

## Addendum, 2.39.0: `set_mode` takes `review` or `watch`, and the plan counts rounds

- **No `comment` mode on the tool**, on both servers. It only armed the page's part selector. The Comment button does that for the person from watch and from review, so an agent never had to switch modes to receive a comment. The page and `live-plan mode comment` keep it. A call that passes `comment` is refused with the two valid values.
- **No `iteration` argument.** `nextReviewRound` (`src/reviewRound.ts`) moves to the next round when review opens after an iterate verdict, in the local session and in the plan object. `live-plan mode review --iteration N` still names a round. An agent with an older skill that still sends `iteration` is not refused; the value is ignored.

## Addendum, 2.40.0: `serve_plan` checks the plan, and `outcome` can leave a comment open

- **No `check_plan` tool**, on both servers. `serve_plan` already ran the same check, but published the plan anyway and returned the error beside the URL. It now refuses a plan with an error and publishes nothing, so a page already served keeps its last good version. A hosted agent sends the plan once instead of twice. The `live-plan check` command stays.
- **No `keep_open` on `reply_to_comment`.** `outcome` takes `open` next to `implemented`, `errored`, and `issues`, so the two can no longer contradict each other. The input is strict: an agent with an older skill that sends `keep_open` gets an error, not a closed comment. The CLI keeps `--keep-open`.
