# ADR 0043: The plan service is also an MCP server, signed in with OAuth

- Status: Accepted
- Date: 2026-12-02
- Adds to: [ADR 0035](0035-six-plan-commands.md) (the six commands stay; the MCP tools are the same six)

## Context

An agent drives a plan through the CLI: `serve`, then `events` again and again in the background, `reply` on comments, `mode review` for a verdict. That depends on the agent running a shell command, keeping a background process, reading its output when it exits, and starting it again. Agents get this wrong in ordinary ways: they forget to start `events` again, read the output of the wrong process, or run in a harness that has no background processes at all. Each mistake looks like the person never answered.

Agents already have a channel built for this: MCP tools. The MCP revision 2026-07-28 made that channel practical here:

- **Stateless requests.** A request carries its protocol version and capabilities in `_meta`. There is no session to keep, so the plan service can answer each request from what it already holds.
- **Long requests stream.** A tool call can answer over SSE with keep-alive frames, so a call that waits minutes for a person is an ordinary request.
- **One SDK for both eras.** `@modelcontextprotocol/server` 2.x serves 2026-07-28 clients and falls back to stateless serving for 2025-era clients from the same tool definitions.

The service has no notion of a user. Its agent stream takes the service token from `registry.json`, which only a process on this machine can read. An HTTP MCP server cannot ask an agent to read that file. The MCP authorization spec expects OAuth 2.1 instead: the resource server answers 401 with a pointer to its metadata, and the client discovers the authorization server, registers, sends the person through a consent page, and trades the code for a token with PKCE.

## Decision

- **`/mcp` on the plan service.** The service that hosts every plan also answers MCP at `http://127.0.0.1:9477/mcp` (`src/mcp/endpoint.ts`). It uses `createMcpHandler` from the SDK with `responseMode: 'sse'`. Each request gets a fresh server instance with the tools; the tools call the plan host and sessions in the same process. Nothing goes through the CLI.
- **Six tools, one per command.** `check_plan`, `serve_plan`, `wait_for_events`, `set_mode`, `reply_to_comment`, and `close_plan` (`src/mcp/planTools.ts`). Each takes the plan file's absolute path and at most three other arguments. The server's `instructions` give the loop. There are no shortcuts, resources, or prompts.
  - `serve_plan` registers the plan in watch mode and opens the page the first time, as `serve` does. A plan that does not compile is still served, and the error comes back with the URL.
  - `wait_for_events` returns the pending submissions, or waits until one arrives, for up to `timeout_seconds` (default 300, at most 3600). It returns an empty list at the timeout. A burst sent together comes back together. While it waits, the session counts it as a listening agent (`PlanSession.listenAgent`), so the page shows the agent connected. Submissions are acked when the call returns. A call the client cancelled leaves them queued. When the client sent a progress token, it gets a progress notification every 15 seconds.
  - `reply_to_comment` replies and marks the comment answered, as `reply` does. `keep_open` matches `--keep-open`.
- **An OAuth 2.1 authorization server in the service** (`src/mcp/oauthServer.ts`):
  - `/.well-known/oauth-protected-resource/mcp` (RFC 9728) and `/.well-known/oauth-authorization-server` (RFC 8414). The issuer is the origin the agent used, so `127.0.0.1`, `localhost`, and `living-plan.local` each work.
  - `POST /oauth/register` (RFC 7591). Public clients only. A redirect URI must be https, http to a loopback host, or an app's own scheme; no fragment, and no `javascript:`, `data:`, or `file:`.
  - `GET /oauth/authorize` shows a consent page with the agent's name, what it may do, and where the sign-in returns. `POST /oauth/authorize` is Allow or Deny. Both answer only a loopback peer, so a page reached over the LAN or through `--host` cannot grant access. The page refuses framing and sends no referrer to another origin.
  - `POST /oauth/token`: authorization code with S256 PKCE, and refresh tokens. A code works once and for 5 minutes. An access token lasts an hour. A refresh token lasts 30 days and is replaced each time it is used. A loopback redirect may change port between registration and use (RFC 8252).
  - `POST /oauth/revoke` (RFC 7009).
  - One scope, `plans`. A token can drive every plan on the service.
- **Tokens outlive the service.** Clients and SHA-256 hashes of tokens are in `mcp-oauth.sqlite` beside `registry.sqlite` (`src/mcp/oauthStore.ts`). They are not in the plan store, which keeps the same tables as D1. Pending consent pages and codes are in memory, so a restart only interrupts a sign-in in progress.
- **`live-plan mcp`.** Starts the service when it is down, prints the URL, the `claude mcp add` line and a generic config line, and the agents signed in. `live-plan mcp revoke [client-id]` signs every agent out, or one. Both go through `/api/mcp/agents`, which takes the service token.
- **The request guard still applies.** `/mcp`, `/oauth/*`, and `/.well-known/*` pass the same Host and Origin checks as every route. A browser-based MCP client on another origin is refused, as any cross-site write is.

## Consequences

- An agent that speaks MCP needs no shell, no background process, and no loop of restarts. `wait_for_events` is a tool call that returns when the person acts.
- The CLI is unchanged and stays the way to drive a plan on the cloud host (`--cloud`), a `--no-registry` plan, `execution`, `search`, and `theme`. The MCP server covers plans on this machine's service only.
- The service has to be running before the agent connects. The CLI and the desktop app start it; an MCP client does not. After a reboot, run `live-plan mcp` once or open the desktop app.
- A client whose tool-call timeout is shorter than the wait gets a timeout error unless it resets its timer on progress. Such a client can pass a smaller `timeout_seconds`. A cancelled wait loses nothing.
- Allowing an agent is a click in a browser on this machine. Anyone who can make that click already controls the plans on it.
- The service now depends on `@modelcontextprotocol/server` and `zod`. Both bundle with `bun build`, so the desktop app's staged service carries them.
