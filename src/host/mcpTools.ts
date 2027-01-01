import { McpServer, type CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { notServed, registerPlanFormatTool } from '../mcp/planFormatTool'
import { clientTakesTasks, createdTaskResult, registerTaskMethods } from '../mcp/waitTasks'
import { pendingFromHello, submissionEvent } from '../submissionEvent'
import type { PlanSubmissionEvent } from '../types'
import { announceAccount } from './accountLive'
import { accountPlans, agentSlotRefusal, planFetch, publishSource, registerPlanFor, syncPlanProgress, type HostEnv } from './app'
import { hostedTaskBackend, startHostedWait, type PollPlan } from './mcpWaitTasks'
import { accountProjects, type AccountProjects } from './projects'
import { projectInSource } from '../planMdx/frontmatter'
import { projectHint, registerListProjectsTool } from '../mcp/projectTools'
import { registerListPlansTool } from '../mcp/listPlansTool'
import { registerRunTool } from '../mcp/runTool'
import type { ExecutionState } from '../execution'
import { ExpectedError, reportError } from './reportError'

/** How long `wait_for_events` waits by default, and at most. */
export const DEFAULT_WAIT_SECONDS = 300
export const MAX_WAIT_SECONDS = 3600
/** After the first submission, wait this long for others sent with it, so one call returns the batch. */
const BATCH_SETTLE_MS = 200
const PROGRESS_EVERY_MS = 15_000
const ID = /^[A-Za-z0-9_-]{8,80}$/
/** The largest plan source an agent can send in one call. */
const MAX_SOURCE_CHARS = 1_000_000

/**
 * Claude Code cuts server instructions at 2048 characters, so the rule to keep the plan current comes
 * first. test/mcpInstructions.test.ts checks the length.
 */
export const HOSTED_SERVER_INSTRUCTIONS = `Living Plan shows a plan you write as a page a person reads and answers, on their Living Plan account.

KEEP THE PLAN CURRENT. The person follows your work on the page, and it shows only what you publish. Call serve_plan with the plan id and the whole new source at each of these moments, not at the end:
- You start a step: set its phase to status="active" before you do the work.
- You finish a step: set it to "done" before you start the next one. Use "blocked" or "failed", with the reason in its body, when it cannot go on.
- The plan changes: a step is new, removed, or different, or there is a decision or an answer.

After an approval, your first active phase starts a run. A run locks answers and comments on the page, also while a phase is blocked. To ask the person then, call update_run with stop, ask, and after the answer call update_run with start. Without an approval there is no run: just ask.

1. Call plan_format once to learn the format, unless you have the live-plan skill. Write one phase for each step. Name the \`project\` in the frontmatter; when list_projects has a name that fits, use exactly that name.
2. Call serve_plan with the source. Fix what it refuses and call again. Keep the plan id, and give the person the URL. If you run on their computer, open a new plan once: \`open "living-plan://cloud/plans/<id>"\` on macOS; if that fails, open the URL in a browser. Later changes show by themselves.
3. Call wait_for_events for what the person submits: answers, comments, verdicts, and edits (take their new source). An empty list means nothing came yet. Call it again while you wait for the person, and with a short timeout after each step while you work.
4. Answer each comment with reply_to_comment.
5. Call set_mode with review when you need a verdict. After iterate, update the plan and call it again.
6. Do the work, and publish at each moment above.
7. When the work is done, publish the final statuses, then call close_plan.`

export type HostedToolOptions = {
  env: HostEnv
  /** The origin the agent called, so page URLs open on the same host. */
  origin: string
  user: { id: string; tier?: unknown }
  version: string
  /** `modern` for a 2026-07-28 request, which can take a task back from wait_for_events. */
  era?: 'legacy' | 'modern'
}

type OwnedPlan = { id: string; token: string; status: string }

/** A refusal the agent reads. A 500 from the plan object arrives as one too, and the object has already logged it. */
class ToolError extends ExpectedError {}

function text(value: unknown, isError = false): CallToolResult {
  return {
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
    ...(isError ? { isError: true } : {}),
  }
}

async function attempt(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run()
  } catch (error) {
    reportError('MCP tool failed', error)
    return text(error instanceof Error ? error.message : String(error), true)
  }
}

/** The plain-text reason a plan route gave, or a short default. */
async function refusal(response: Response, fallback: string): Promise<string> {
  const body = await response.text().catch(() => '')
  try {
    const parsed = JSON.parse(body) as { error?: unknown }
    if (typeof parsed.error === 'string' && parsed.error) return parsed.error
  } catch {
    // Plain text.
  }
  return body.trim().slice(0, 500) || `${fallback} (HTTP ${response.status})`
}

function deleted(meta: string | null): boolean {
  try {
    return Boolean((JSON.parse(meta ?? '{}') as { deletedAt?: unknown }).deletedAt)
  } catch {
    return false
  }
}

async function ownedPlan(env: HostEnv, userId: string, planId: string): Promise<OwnedPlan> {
  if (!ID.test(planId)) throw new ToolError('Pass the plan id serve_plan returned.')
  const row = await env.DB.prepare('SELECT id, user_id, token, status, meta FROM plans WHERE id = ?')
    .bind(planId)
    .first<{ id: string; user_id: string; token: string; status: string; meta: string | null }>()
  if (!row || row.user_id !== userId || deleted(row.meta)) throw new ToolError('No plan with that id on this account. Call serve_plan to publish it.')
  return { id: row.id, token: row.token, status: row.status }
}

function openPlan(plan: OwnedPlan): OwnedPlan {
  if (plan.status !== 'running') throw new ToolError('This plan is closed. Call serve_plan with its id to open it again.')
  return plan
}

/** A request to the plan object as its agent, with the plan bearer the CLI keeps in cloud.json. */
function asAgent(plan: OwnedPlan, method: string, body?: unknown): Request {
  return new Request('https://plan.internal/', {
    method,
    headers: { authorization: `Bearer ${plan.token}`, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

async function checkSource(source: string): Promise<{ title?: string; error?: string } | null> {
  try {
    // Loaded on first use, like the parser in the plan object.
    const { checkPlanSource } = await import('../planCheckSource')
    return await checkPlanSource(source)
  } catch (error) {
    // A plan that does not parse is the agent's to fix. These are faults in the checker.
    if (error instanceof TypeError || error instanceof RangeError || error instanceof ReferenceError) reportError('Plan check failed', error)
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

/** The account's projects before a plan is published. Null when they cannot be read, which is no reason not to publish. */
async function projectsBefore(env: HostEnv, userId: string): Promise<AccountProjects | null> {
  try {
    return await accountProjects(env.DB, userId)
  } catch (error) {
    reportError('Project names read failed', error)
    return null
  }
}

function hintFor(before: AccountProjects | null, planId: string, source: string) {
  return before ? projectHint({ named: projectInSource(source), chosen: before.chosen(planId) }, before) : {}
}

function shown(event: PlanSubmissionEvent) {
  return { event: event.event, id: event.id, seq: event.seq, data: event.data }
}

type AgentSocket = {
  accept(): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
  addEventListener(type: 'close' | 'error', listener: () => void): void
  close(code?: number, reason?: string): void
}

/**
 * Listen on the plan object's agent socket, until the person submits
 * something, the timeout passes, or the call is cancelled. The open socket is what shows the agent
 * connected on the page. Submissions that reach a call still open are acked; a cancelled call leaves
 * them queued for the next one.
 */
export async function waitOnPlan(
  env: HostEnv,
  plan: OwnedPlan,
  timeoutMs: number,
  signal: AbortSignal,
  onTick?: (elapsedMs: number) => void,
): Promise<{ events: PlanSubmissionEvent[]; mode: string | null; closed: boolean }> {
  const refused = await agentSlotRefusal(env, plan.id)
  if (refused) throw new ToolError(await refusal(refused, 'The agent could not connect'))
  const upgrade = new Request('https://plan.internal/api/agent-events', {
    headers: { upgrade: 'websocket', authorization: `Bearer ${plan.token}` },
  })
  const response = await planFetch(env, plan.id, upgrade, '/api/agent-events', '')
  const socket = (response as Response & { webSocket?: AgentSocket | null }).webSocket
  if (!socket) throw new ToolError(await refusal(response, 'The agent could not connect'))
  socket.accept()
  const started = Date.now()
  const received = new Map<string, PlanSubmissionEvent>()
  let mode: string | null = null
  let closed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let tick: ReturnType<typeof setInterval> | undefined
  try {
    await new Promise<void>((finish) => {
      const settle = () => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(finish, BATCH_SETTLE_MS)
      }
      const take = (event: PlanSubmissionEvent | null) => {
        if (!event || event.deliveredAt != null || received.has(event.id)) return
        received.set(event.id, event)
        settle()
      }
      socket.addEventListener('message', ({ data }) => {
        let frame: { event?: unknown; data?: unknown }
        try {
          frame = JSON.parse(String(data)) as { event?: unknown; data?: unknown }
        } catch {
          return
        }
        if (frame.event === 'hello') {
          const hello = frame.data as { mode?: unknown } | null
          if (typeof hello?.mode === 'string') mode = hello.mode
          for (const event of pendingFromHello(frame.data)) take(event)
        } else if (frame.event === 'notice') {
          take(submissionEvent(frame.data))
        } else if (frame.event === 'mode') {
          const next = (frame.data as { mode?: unknown } | null)?.mode
          if (typeof next === 'string') mode = next
        }
      })
      const onClose = () => {
        closed = true
        finish()
      }
      socket.addEventListener('close', onClose)
      socket.addEventListener('error', onClose)
      signal.addEventListener('abort', () => finish(), { once: true })
      timer = setTimeout(finish, timeoutMs)
      if (onTick) tick = setInterval(() => onTick(Date.now() - started), PROGRESS_EVERY_MS)
      if (signal.aborted) finish()
    })
  } finally {
    if (timer) clearTimeout(timer)
    if (tick) clearInterval(tick)
    try {
      socket.close(1000, 'done')
    } catch {
      // Already closed.
    }
  }
  const events = [...received.values()].sort((left, right) => left.seq - right.seq)
  if (events.length > 0 && !signal.aborted && !closed) {
    const ack = await planFetch(env, plan.id, asAgent(plan, 'POST', { ids: events.map((event) => event.id) }), '/api/agent-events/ack', '')
    if (!ack.ok) throw new ToolError(await refusal(ack, 'The events could not be marked received'))
  }
  // A close after the batch arrived still hands the batch over.
  return { events: signal.aborted ? [] : events, mode, closed: closed && events.length === 0 }
}

/** The plan's mode, read as the account. Null when the plan object does not say. */
async function planMode(env: HostEnv, planId: string): Promise<string | null> {
  const view = await planFetch(env, planId, new Request('https://plan.internal/'), '/view', 'account')
  if (!view.ok) return null
  const { mode } = (await view.json()) as { mode?: unknown }
  return typeof mode === 'string' ? mode : null
}

/**
 * One look at the plan for a background wait, without the socket: what the person submitted that
 * no agent has received yet ends the wait, and so does the plan closing or the deadline.
 */
function pollPlan(env: HostEnv, userId: string): PollPlan {
  return async (planId, timedOut) => {
    const owned = await ownedPlan(env, userId, planId)
    if (owned.status !== 'running') return { result: text('The plan was closed while waiting.', true) }
    // Read as the account, as serve_plan does; the plan bearer only writes.
    const response = await planFetch(env, owned.id, new Request('https://plan.internal/'), '/api/events', 'account')
    if (!response.ok) throw new ToolError(await refusal(response, 'The plan could not be read'))
    const events = pendingFromHello(await response.json()).sort((left, right) => left.seq - right.seq)
    if (events.length === 0 && !timedOut) return null
    const result = text({ events: events.map(shown), mode: await planMode(env, owned.id), timedOut: events.length === 0 })
    if (events.length === 0) return { result }
    return {
      result,
      deliver: async () => {
        const ack = await planFetch(env, owned.id, asAgent(owned, 'POST', { ids: events.map((event) => event.id) }), '/api/agent-events/ack', '')
        if (!ack.ok) throw new ToolError(await refusal(ack, 'The events could not be marked received'))
      },
    }
  }
}

/** One MCP server with the plan tools for one account. The handler builds one per request. */
export function createHostedPlanTools(options: HostedToolOptions): McpServer {
  const { env, origin, user } = options
  const planUrl = (id: string) => `${origin}/plans/${id}/`
  const planId = z.string().min(1).max(80).describe('The plan id serve_plan returned')
  const source = z.string().min(1).max(MAX_SOURCE_CHARS).describe('The whole plan, in the .plan.md format')
  const server = new McpServer(
    { name: 'living-plan', title: 'Living Plan', version: options.version },
    { instructions: HOSTED_SERVER_INSTRUCTIONS },
  )

  const projects = () => accountProjects(env.DB, user.id)
  const projectsFailed = (error: unknown) => reportError('Project names read failed', error)
  registerPlanFormatTool(server, projects, projectsFailed)
  registerListProjectsTool(server, projects, projectsFailed)
  registerListPlansTool(server, () => accountPlans(env, user.id, origin), (error) => reportError('Plans read failed', error))
  // Tasks are a 2026-07-28 extension; a 2025 client keeps the blocking call.
  const tasks = options.era === 'modern'
  if (tasks) registerTaskMethods(server, hostedTaskBackend(env.DB, user.id, pollPlan(env, user.id)))

  server.registerTool(
    'serve_plan',
    {
      title: 'Publish a plan',
      description:
        'Check the plan, publish it as a page on the Living Plan account, and return its id and URL. ' +
        'A plan with an error is refused with what to fix, and a page already served keeps its last good version. ' +
        'Pass the id to publish a new version of a plan already served; its answers and comments stay. ' +
        'While you work, call it again each time a step starts (its phase is active), ends (done), or stops (blocked or failed), and each time the plan changes. The page shows only what you publish here.',
      inputSchema: z.object({ source, plan: planId.optional().describe('The id of a plan already served, to update it') }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ source: markdown, plan }) =>
      attempt(async () => {
        const checked = await checkSource(markdown)
        if (checked?.error) return text(notServed(checked.error), true)
        const title = (checked?.title || 'Living plan').slice(0, 200)
        const before = await projectsBefore(env, user.id)
        if (!plan) {
          const registered = await registerPlanFor(env, user, { markdown, title, mode: 'watch' }, origin)
          if (!registered.ok) return text(await refusal(registered, 'The plan could not be published'), true)
          const body = (await registered.json()) as { plan: { id: string; mode: string } }
          return text({ id: body.plan.id, url: planUrl(body.plan.id), mode: body.plan.mode, ...hintFor(before, body.plan.id, markdown) })
        }
        const owned = await ownedPlan(env, user.id, plan)
        if (owned.status !== 'running') {
          const reopened = await registerPlanFor(env, user, { cloudId: owned.id, markdown, title, mode: 'watch' }, origin)
          if (!reopened.ok) return text(await refusal(reopened, 'The plan could not be opened again'), true)
        }
        // An edit the person made on the page that this agent has not received would be lost.
        const events = await planFetch(env, owned.id, new Request('https://plan.internal/'), '/api/events', 'account')
        if (events.ok) {
          const { pending } = (await events.json()) as { pending?: Array<{ event?: unknown }> }
          if (pending?.some((event) => event.event === 'edit')) {
            return text('The person edited this plan on the page. Call wait_for_events to get their edit, work it into your source, then call serve_plan again.', true)
          }
        }
        const view = await planFetch(env, owned.id, new Request('https://plan.internal/'), '/view', 'account')
        if (!view.ok) return text(await refusal(view, 'The plan could not be read'), true)
        const current = (await view.json()) as { revision?: number; mode?: string }
        const published = await publishSource(
          asAgent(owned, 'PUT', { markdown, title, revision: current.revision ?? 0 }),
          env,
          owned.id,
          '',
        )
        // Only a stale revision answers with JSON. A closed plan is refused with its reason as text.
        if (published.status === 409 && published.headers.get('content-type')?.includes('json')) {
          return text('The plan changed on the page while you published. Call wait_for_events, then serve_plan again.', true)
        }
        if (!published.ok) return text(await refusal(published, 'The plan could not be published'), true)
        const { revision } = (await published.json()) as { revision?: number }
        return text({ id: owned.id, url: planUrl(owned.id), mode: current.mode ?? 'watch', revision, ...hintFor(before, owned.id, markdown) })
      }),
  )

  server.registerTool(
    'wait_for_events',
    {
      title: 'Wait for the person',
      description:
        'Wait for what the person submits on the plan page: answers (interaction), comments (comment), verdicts (review), and edits (edit). ' +
        'Returns as soon as something arrives, or an empty list after timeout_seconds. Call it again to keep listening. ' +
        'While you work, call it after each step with a short timeout, after you update the plan. ' +
        'A client with the MCP tasks extension gets a task at once and polls tasks/get, so the agent is not blocked while it waits.',
      inputSchema: z.object({
        plan: planId,
        timeout_seconds: z
          .number()
          .int()
          .min(1)
          .max(MAX_WAIT_SECONDS)
          .optional()
          .describe(`Seconds to wait before returning an empty list. Default ${DEFAULT_WAIT_SECONDS}.`),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    ({ plan, timeout_seconds }, ctx) =>
      attempt(async () => {
        const owned = openPlan(await ownedPlan(env, user.id, plan))
        const timeoutMs = (timeout_seconds ?? DEFAULT_WAIT_SECONDS) * 1000
        if (tasks && clientTakesTasks(ctx)) return createdTaskResult(await startHostedWait(env.DB, user.id, owned.id, timeoutMs))
        const progressToken = ctx.mcpReq._meta?.progressToken
        const onTick =
          progressToken === undefined
            ? undefined
            : (elapsedMs: number) =>
                void ctx.mcpReq
                  .notify({
                    method: 'notifications/progress',
                    params: { progressToken, progress: Math.round(elapsedMs / 1000), message: 'Waiting for the person' },
                  })
                  .catch(() => undefined)
        const { events, mode, closed } = await waitOnPlan(env, owned, timeoutMs, ctx.mcpReq.signal, onTick)
        if (closed) return text('The plan was closed while waiting.', true)
        return text({ events: events.map(shown), mode, timedOut: events.length === 0 })
      }),
  )

  server.registerTool(
    'set_mode',
    {
      title: 'Set the page mode',
      description:
        'review asks the person for a verdict (approve, deny, or iterate), which arrives through wait_for_events. After approve or deny the page goes back to watch by itself. After iterate, set review again to start the next round. Set watch only to withdraw a review. The person can comment in either mode.',
      inputSchema: z.object({
        plan: planId,
        mode: z.enum(['review', 'watch']),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ plan, mode }) =>
      attempt(async () => {
        const owned = openPlan(await ownedPlan(env, user.id, plan))
        const response = await planFetch(env, owned.id, asAgent(owned, 'POST', { mode }), '/api/mode', '')
        if (!response.ok) return text(await refusal(response, 'The mode did not change'), true)
        await syncPlanProgress(env, owned.id, Date.now())
        await announceAccount(env, user.id)
        return text(await response.json())
      }),
  )

  server.registerTool(
    'reply_to_comment',
    {
      title: 'Reply to a comment',
      description: 'Reply to a comment from wait_for_events and mark it answered. Set outcome to open to reply and leave it open.',
      // Strict: an older agent's `keep_open` would otherwise be dropped, and the comment closed.
      inputSchema: z.strictObject({
        plan: planId,
        comment_id: z.string().min(1).max(200).describe('The id in the comment event data'),
        text: z.string().min(1).max(4000),
        outcome: z
          .enum(['implemented', 'errored', 'issues', 'open'])
          .optional()
          .describe('How it ended. Default implemented. open leaves the comment open, for a question back or an update on a long change.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    ({ plan, comment_id, text: reply, outcome }) =>
      attempt(async () => {
        const owned = openPlan(await ownedPlan(env, user.id, plan))
        const path = `/api/comments/${encodeURIComponent(comment_id)}`
        const replied = await planFetch(env, owned.id, asAgent(owned, 'POST', { text: reply }), `${path}/reply`, '')
        if (!replied.ok) return text(await refusal(replied, 'The reply was not saved'), true)
        if (outcome === 'open') return text({ ok: true, commentId: comment_id, outcome })
        const addressed = await planFetch(env, owned.id, asAgent(owned, 'POST', outcome ? { outcome } : {}), `${path}/address`, '')
        if (!addressed.ok) return text(await refusal(addressed, 'The comment was not marked answered'), true)
        return text({ ok: true, commentId: comment_id, outcome: outcome ?? 'implemented' })
      }),
  )

  registerRunTool(server, planId, attempt, async (plan, action, patch) => {
    const owned = openPlan(await ownedPlan(env, user.id, plan))
    const response = await planFetch(env, owned.id, asAgent(owned, 'POST', patch), `/api/execution/${action}`, '')
    if (!response.ok) throw new ToolError(await refusal(response, 'The run did not change'))
    await syncPlanProgress(env, owned.id, Date.now())
    await announceAccount(env, user.id)
    return ((await response.json()) as { execution: ExecutionState }).execution
  })

  server.registerTool(
    'close_plan',
    {
      title: 'Close a plan',
      description: 'Close the plan page when the work is done. Publish the final status of every phase first. The plan stays in the account dashboard history.',
      inputSchema: z.object({ plan: planId }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ plan }) =>
      attempt(async () => {
        const owned = await ownedPlan(env, user.id, plan)
        if (owned.status !== 'running') return text({ ok: true, closed: planUrl(owned.id) })
        const response = await planFetch(env, owned.id, asAgent(owned, 'DELETE'), '/', '')
        if (!response.ok) return text(await refusal(response, 'The plan did not close'), true)
        await env.DB.prepare(`UPDATE plans SET status = 'executed', ended_at = ? WHERE id = ?`).bind(Date.now(), owned.id).run()
        await announceAccount(env, user.id)
        return text({ ok: true, closed: planUrl(owned.id) })
      }),
  )

  return server
}
