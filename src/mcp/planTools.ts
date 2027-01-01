import { dirname, isAbsolute, resolve } from 'node:path'
import { McpServer, type CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { HttpError } from '../http'
import type { OpenedIn } from '../openUrl'
import { checkPlanFile } from '../planCheck'
import type { LocalWaitTasks } from './localWaitTasks'
import { notServed, registerPlanFormatTool } from './planFormatTool'
import { clientTakesTasks, createdTaskResult, registerTaskMethods } from './waitTasks'
import { projectHint, registerListProjectsTool, type ProjectsInUse } from './projectTools'
import { registerRunTool } from './runTool'
import type { ExecutionState } from '../execution'
import type { PlanHost } from '../planHost'
import type { PlanSession } from '../planSession'
import type { PlanSubmissionEvent } from '../types'

/** How long `wait_for_events` waits by default, and at most. */
export const DEFAULT_WAIT_SECONDS = 300
export const MAX_WAIT_SECONDS = 3600
/** After the first submission, wait this long for others sent with it, so one call returns the batch. */
const BATCH_SETTLE_MS = 200
const PROGRESS_EVERY_MS = 15_000

export const SERVER_INSTRUCTIONS = `Living Plan shows a plan file you write as a page a person reads and answers.

1. Call plan_format once to learn the format, unless you have the live-plan skill. Write the plan as a .plan.md file.
2. Call serve_plan. The dashboard groups plans by \`project\` in the frontmatter, or by Git repository without one. When list_projects has a name that fits, use exactly that name. A plan with an error is refused with what to fix; fix it and call again. The first time this computer serves a plan, its page opens for the person: in the Living Plan app when it is installed, else in the browser. "opened" in the result says where; tell the person to look there. When the person asks to see the page again, run \`open "living-plan://plans/<id>"\` on macOS, and \`open <url>\` for a browser tab when that fails.
3. Call wait_for_events, again and again. Each call returns what the person submitted: answers (interaction), comments (comment), and verdicts (review). An empty list means nothing came in yet; call it again. A client that speaks the MCP tasks extension gets a task back at once and polls it, so the wait does not hold up the agent.
4. Answer each comment with reply_to_comment. Edit the plan file to show progress; the page updates by itself. Call serve_plan again after a larger edit to check the file.
5. Call set_mode with review when you need the person to approve, deny, or ask for another iteration. After an iterate verdict, update the plan and call it again. The person can comment at any time, without a mode change.
6. Call close_plan when the work is done.

update_run is optional: it draws a custom live diagram on the Workflow tab, or starts and stops the run by hand. list_projects gives the project names in use. Every tool but plan_format and list_projects takes the plan file's absolute path.`

export type PlanToolOptions = {
  planHost: PlanHost
  /** The page URL of a hosted plan. */
  planUrl: (id: string) => string
  /** Open a newly served page for the person. Resolves where it opened, or nothing when it did not. */
  openPage: (url: string) => Promise<OpenedIn | null | void>
  /** The projects in use on the dashboard. */
  projects: () => ProjectsInUse
  /** The project a hosted plan names, or its repository, and whether the person chose another. */
  planProject: (id: string) => { named: string | null; chosen: boolean }
  version: string
  /** Background waits, when this request's agent is known and speaks the 2026-07-28 protocol. */
  tasks?: { store: LocalWaitTasks; owner: string }
}

const planPath = z.string().describe('Absolute path of the .plan.md file')

function text(value: unknown, isError = false): CallToolResult {
  return {
    content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
    ...(isError ? { isError: true } : {}),
  }
}

function failure(error: unknown): CallToolResult {
  if (error instanceof HttpError) return text(error.message, true)
  if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') {
    return text('No file at that path.', true)
  }
  return text(error instanceof Error ? error.message : String(error), true)
}

/** Run a tool body and turn a thrown error into a tool error the agent can read. */
async function attempt(run: () => Promise<CallToolResult> | CallToolResult): Promise<CallToolResult> {
  try {
    return await run()
  } catch (error) {
    return failure(error)
  }
}

function planFile(plan: string): string {
  if (!isAbsolute(plan)) throw new HttpError(400, 'Pass the plan file as an absolute path.')
  if (!plan.endsWith('.md')) throw new HttpError(400, 'A plan file ends in .md.')
  return resolve(plan)
}

function openSession(planHost: PlanHost, plan: string): PlanSession {
  const session = planHost.sessionForPath(planFile(plan))
  if (!session) throw new HttpError(404, 'This plan is not open. Call serve_plan first.')
  return session
}

/** The submission as an agent gets it: event, id, seq, and data. */
function shown(event: PlanSubmissionEvent) {
  return { event: event.event, id: event.id, seq: event.seq, data: event.data }
}

/**
 * Wait until the person submits something, the timeout passes, or the call is cancelled. While it
 * waits, the page shows an agent connected. Submissions that reach a call still open are marked
 * delivered, unless `acknowledge` is false and the caller marks them when it hands them over; a
 * cancelled call leaves them queued for the next one.
 */
export async function waitForSubmissions(
  session: PlanSession,
  timeoutMs: number,
  signal: AbortSignal,
  onTick?: (elapsedMs: number) => void,
  acknowledge = true,
): Promise<{ events: PlanSubmissionEvent[]; closed: boolean }> {
  const listening = new AbortController()
  const started = Date.now()
  const received = new Map<string, PlanSubmissionEvent>()
  let closed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let tick: ReturnType<typeof setInterval> | undefined
  try {
    await new Promise<void>((finish) => {
      const settle = () => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(finish, BATCH_SETTLE_MS)
      }
      const take = (event: PlanSubmissionEvent) => {
        if (event.deliveredAt != null || received.has(event.id)) return
        received.set(event.id, event)
        settle()
      }
      signal.addEventListener('abort', () => finish(), { once: true })
      const pending = session.listenAgent(
        {
          onNotice: take,
          onClose: () => {
            closed = true
            finish()
          },
        },
        listening.signal,
      )
      for (const event of pending) take(event)
      if (received.size === 0) timer = setTimeout(finish, timeoutMs)
      if (onTick) tick = setInterval(() => onTick(Date.now() - started), PROGRESS_EVERY_MS)
      if (signal.aborted) finish()
    })
  } finally {
    if (timer) clearTimeout(timer)
    if (tick) clearInterval(tick)
    listening.abort()
  }
  const events = [...received.values()].sort((left, right) => left.seq - right.seq)
  if (acknowledge && events.length > 0 && !signal.aborted && !closed) session.acknowledgeEvents({ ids: events.map((event) => event.id) })
  return { events: signal.aborted ? [] : events, closed }
}

/** One MCP server instance with the plan tools. The handler builds one per request. */
export function createPlanToolServer(options: PlanToolOptions): McpServer {
  const { planHost } = options
  const server = new McpServer(
    { name: 'living-plan', title: 'Living Plan', version: options.version },
    { instructions: SERVER_INSTRUCTIONS },
  )

  // A failed read is told to the agent, or left out of the answer.
  registerPlanFormatTool(server, options.projects, () => undefined)
  registerListProjectsTool(server, options.projects, () => undefined)
  if (options.tasks) registerTaskMethods(server, options.tasks.store.backend(options.tasks.owner))

  server.registerTool(
    'serve_plan',
    {
      title: 'Show a plan',
      description:
        'Check the plan, open it as a page for the person, and return its URL. A plan with an error is refused with what to fix. The page opens on this computer only the first time; "opened" says where (app, web-app, or browser). Serving an open plan again keeps its answers and comments.',
      inputSchema: z.object({ plan: planPath }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ plan }) =>
      attempt(async () => {
        const path = planFile(plan)
        const checked = await checkPlanFile(path)
        if (checked.error) return text(notServed(checked.error), true)
        const before = options.projects()
        const hosted = await planHost.register({ planPath: path, mode: 'watch', cwd: dirname(path) })
        const openedIn = await options.openPage(hosted.url).catch(() => null)
        return text({
          id: hosted.id,
          url: hosted.url,
          mode: hosted.mode,
          plan: hosted.planPath,
          ...(openedIn ? { opened: openedIn } : {}),
          ...projectHint(options.planProject(hosted.id), before),
        })
      }),
  )

  server.registerTool(
    'wait_for_events',
    {
      title: 'Wait for the person',
      description:
        'Wait for what the person submits on the plan page: answers (interaction), comments (comment), and verdicts (review). ' +
        'Returns as soon as something arrives, or an empty list after timeout_seconds. Call it again to keep listening. ' +
        'A client with the MCP tasks extension gets a task at once and polls tasks/get, so the agent is not blocked while it waits.',
      inputSchema: z.object({
        plan: planPath,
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
        const session = openSession(planHost, plan)
        const timeoutMs = (timeout_seconds ?? DEFAULT_WAIT_SECONDS) * 1000
        const finish = (events: PlanSubmissionEvent[], closed: boolean) =>
          closed
            ? text('The plan was closed while waiting.', true)
            : text({ events: events.map(shown), mode: session.mode, timedOut: events.length === 0 })
        if (options.tasks && clientTakesTasks(ctx)) {
          return createdTaskResult(options.tasks.store.start(session, options.tasks.owner, timeoutMs, finish))
        }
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
        const { events, closed } = await waitForSubmissions(session, timeoutMs, ctx.mcpReq.signal, onTick)
        return finish(events, closed)
      }),
  )

  server.registerTool(
    'set_mode',
    {
      title: 'Set the page mode',
      description:
        'review asks the person for a verdict (approve, deny, or iterate), which arrives through wait_for_events. After approve or deny the page goes back to watch by itself. After iterate, set review again to start the next round. Set watch only to withdraw a review. The person can comment in either mode.',
      inputSchema: z.object({
        plan: planPath,
        mode: z.enum(['review', 'watch']),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ plan, mode }) =>
      attempt(() => {
        const session = openSession(planHost, plan)
        return text(session.updateMode({ mode }))
      }),
  )

  server.registerTool(
    'reply_to_comment',
    {
      title: 'Reply to a comment',
      description:
        'Reply to a comment from wait_for_events and mark it answered. Set outcome to open to reply and leave it open.',
      // Strict: an older agent's `keep_open` would otherwise be dropped, and the comment closed.
      inputSchema: z.strictObject({
        plan: planPath,
        comment_id: z.string().min(1).describe('The id in the comment event data'),
        text: z.string().min(1).max(4000),
        outcome: z
          .enum(['implemented', 'errored', 'issues', 'open'])
          .optional()
          .describe('How it ended. Default implemented. open leaves the comment open, for a question back or an update on a long change.'),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    ({ plan, comment_id, text: reply, outcome }) =>
      attempt(() => {
        const session = openSession(planHost, plan)
        session.replyToComment(comment_id, { text: reply })
        if (outcome === 'open') return text({ ok: true, commentId: comment_id, outcome })
        session.addressComment(comment_id, outcome ? { outcome } : {})
        return text({ ok: true, commentId: comment_id, outcome: outcome ?? 'implemented' })
      }),
  )

  registerRunTool(server, planPath, attempt, (plan, action, patch) => {
    const session = openSession(planHost, plan)
    const changed = { start: session.startExecution, push: session.pushExecution, stop: session.stopExecution }[action](patch)
    return (changed as { execution: ExecutionState }).execution
  })

  server.registerTool(
    'close_plan',
    {
      title: 'Close a plan',
      description: 'Close the plan page when the work is done. The plan file stays; the run moves to the dashboard history.',
      inputSchema: z.object({ plan: planPath }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    ({ plan }) =>
      attempt(async () => {
        const session = openSession(planHost, plan)
        await planHost.closePlan(session.id)
        return text({ ok: true, closed: options.planUrl(session.id) })
      }),
  )

  return server
}
