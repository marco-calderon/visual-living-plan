# ADR 0045: `wait_for_events` answers a tasks-aware client with an MCP task, so the agent is not blocked while the person decides

- Status: Accepted
- Date: 2026-12-06
- Adds to: [ADR 0043](0043-mcp-server.md) and [ADR 0044](0044-hosted-mcp-server.md) (the same tool, on both servers)

## Context

`wait_for_events` holds a `tools/call` open until the person submits something or `timeout_seconds` passes, up to an hour. For that whole time the agent's turn is stuck on one tool call. It cannot work on anything else, and an MCP client with a short tool timeout cuts the call off.

The other tools return in well under a second, so they do not need this. `wait_for_events` is the one that waits on a person.

MCP 2026-07-28 moved tasks out of the core protocol and into an official extension, `io.modelcontextprotocol/tasks` ([changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog), [extension spec](https://modelcontextprotocol.github.io/ext-tasks/specification/2026-07-28/tasks.html)). In that extension:

- A client declares the extension in each request's `_meta["io.modelcontextprotocol/clientCapabilities"].extensions`. A server lists it in `server/discover` under `capabilities.extensions`.
- For a request that declared it, the server MAY answer `tools/call` with a `CreateTaskResult` (`resultType: "task"`, `taskId`, `status`, `createdAt`, `lastUpdatedAt`, `ttlMs`, `pollIntervalMs`) in place of the tool result, at its own discretion, per request. The client must accept either.
- The client polls `tasks/get`. A `completed` task carries the tool result as `result`. `tasks/cancel` is cooperative. `tasks/update` answers input requests. `tasks/result` and `tasks/list` from the 2025-11-25 draft are gone.
- Unknown and expired task ids get `-32602`. Task ids must be unguessable, and every task request must be authorized.

The TypeScript SDK we use (`@modelcontextprotocol/server` 2.4.0) has no task store, but it supports the extension at the seams that matter: a `tools/call` handler may return a `resultType` other than `complete` and it passes through on the 2026 wire; `tasks/get` and `tasks/cancel` can be registered with custom schemas on a 2026 server; and the request's client capabilities are on `ctx.mcpReq.envelope`. `@modelcontextprotocol/ext-tasks` 0.2.3 is a client and receiver library only.

## Decision

- **Only `wait_for_events` becomes a task.** When the request is 2026-07-28 and declares the tasks extension, it returns a task at once. Otherwise it waits and returns as before, so a 2025 client, or a 2026 client without the extension, sees no change.
- **Shared wire code** in `src/mcp/waitTasks.ts`, with no Node imports so the Worker can use it: reading the client's capability, task ids (`task_` and 48 hex characters from `crypto.getRandomValues`), the `CreateTaskResult` and `tasks/get` shapes, and `registerTaskMethods`, which advertises the extension and answers `tasks/get`, `tasks/update` (a wait asks for no input, so it is an empty ack), and `tasks/cancel`. A task another agent started reads as not found (`-32602`), the same as a made-up id.
- **On the plan service, the wait runs in the background** (`src/mcp/localWaitTasks.ts`). `LocalWaitTasks` lives on the MCP endpoint, outside the per-request servers, and runs the same `waitForSubmissions` as the blocking call, so the page shows the agent connected while the task waits. A task belongs to the OAuth client that started it.
- **On the Worker, a task is a D1 row and each poll looks at the plan once** (`src/host/mcpWaitTasks.ts`). A Worker cannot hold a wait open between requests. `mcp_wait_tasks` is created on first use, like the OAuth tables. `tasks/get` reads the plan object's undelivered submissions (`GET /api/events`); any completes the task, and so do the plan closing and the deadline. A task belongs to the account. The poll does not open the agent socket.
- **Submissions are marked delivered when a task hands them over.** Locally, `tasks/get` acks the batch the first time it returns the completed task. On the Worker, the poll that stores the result acks it, and only after the row is updated, so two concurrent polls cannot both deliver. A task no one polls leaves its batch queued for the next wait, as a cancelled blocking call does.
- **Lifetime.** `ttlMs` is the wait plus an hour from creation. A finished task's result can be read again until then. `pollIntervalMs` is 2 seconds. An agent can have 50 waits running at once per server.

## Consequences

- An agent whose MCP client speaks the tasks extension gets control back right away and can keep working while the person reads the plan. The client polls on its behalf.
- Clients without the extension keep the blocking call, with its progress notifications. Both paths return the same `{ events, mode, timedOut }` result, so the skill's loop does not change.
- Local tasks are in memory: a service restart forgets them, and their batches stay queued for the next wait.
- On the Worker, a waiting task does not show the agent as connected on the page, and does not take a listening slot, because nothing holds the socket. Each poll is a D1 read and a plan object read.
- `notifications/tasks` through `subscriptions/listen` is not sent. The extension says clients must not depend on it.
- Whether an agent is actually freed depends on its client. Each client's support is listed in the [MCP client matrix](https://modelcontextprotocol.io/extensions/client-matrix).
