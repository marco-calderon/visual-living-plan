import { DurableObject } from 'cloudflare:workers'
import { Elysia } from 'elysia'
import { AGENT_LEASE_REFRESH_MS, agentPresence, type AgentPresence } from '../agentPresence'
import { announcePlan, type LiveEnv } from './accountLive'
import { bodyDidNotParse, rehydrateRequest } from './rehydrateRequest'
import { hostedSearch } from './hostedSearch'
import { SOCKET_PING, SOCKET_PONG } from '../socketPing'
import { InvalidBody, reportError } from './reportError'
import {
  ackEvents,
  actorAllows,
  agentHello,
  bearerMatches,
  agentSeenAt,
  closedWithoutReason,
  closePlan,
  markAgentSeen,
  planIdOf,
  rememberPlanId,
  executionView,
  initPlan,
  migratePlan,
  planHosted,
  planProgress,
  pendingEvents,
  planTier,
  planView,
  PlanRoomError,
  putBlob,
  commitUserMutation,
  planSnapshot,
  putExecution,
  putSource,
  socketLimit,
  StaleRevision,
  editSource,
  submitComment,
  submitInteraction,
  submitReview,
  addressComment,
  browserHello,
  changeExecution,
  executionActive,
  liveExecution,
  settleRun,
  settleUnexplainedClose,
  markCommentAddressing,
  replyToComment,
  touchPlan,
  updateMode,
  type Outbound,
  type PlanSql,
} from './planRoom'
import type { UserMutationKind } from '../offlineSync'
import { pushNoticesFor, type PushTrigger } from './pushNotices'
import { pushToAccount } from './pushStore'
import type { ExecutionAction } from '../execution'

/** Socket tags. An agent socket is a CLI command waiting on the plan. A page socket reads it. */
const AGENT_TAG = 'agent'
const PAGE_TAG = 'read'
const OPEN = 1

type SqlExec = {
  exec(query: string, ...bindings: unknown[]): { toArray(): Array<Record<string, unknown>> }
}

export class PlanObject extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never)
    // A new room, such as one on a Worker Preview, has no tables until something creates them.
    migratePlan(this.sql())
    // Answered by the runtime, so a page can tell a live socket from a dead one without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(SOCKET_PING, SOCKET_PONG))
  }

  private sql(): PlanSql {
    return this.ctx.storage.sql as unknown as SqlExec
  }

  private publish(outbound: Outbound[]): void {
    const payload = outbound.map((item) => JSON.stringify(item))
    for (const socket of this.ctx.getWebSockets()) {
      for (const item of payload) {
        try {
          socket.send(item)
        } catch {
          // A socket can close between the list and the send.
        }
      }
    }
  }

  /** Open agent sockets. A socket that is closing can still be listed while its close runs. */
  private agentSockets(except?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets(AGENT_TAG).filter((socket) => socket !== except && socket.readyState === OPEN)
  }

  private presence(except?: WebSocket): AgentPresence {
    return agentPresence(this.agentSockets(except).length, agentSeenAt(this.sql()))
  }

  /** Sent to pages only. An agent socket does not need to hear about itself. */
  private publishPages(outbound: Outbound[]): void {
    const payload = outbound.map((item) => JSON.stringify(item))
    for (const socket of this.ctx.getWebSockets()) {
      if (this.ctx.getTags(socket).includes(AGENT_TAG)) continue
      for (const item of payload) {
        try {
          socket.send(item)
        } catch {
          // A socket can close between the list and the send.
        }
      }
    }
  }

  /**
   * Save presence on the plan's dashboard row. `agentCheckedAt` is the lease the dashboard reads,
   * renewed by the alarm while an agent stays connected. Best effort: a failed write leaves the
   * lease to run out.
   */
  /** Answers whether it changed the row. With `ifConnected`, only a row that says an agent is connected changes. */
  private async savePresence(presence: AgentPresence, ifConnected = false): Promise<boolean> {
    const id = planIdOf(this.sql())
    const db = (this.env as unknown as { DB?: D1Database }).DB
    if (!id || !db) return false
    try {
      const saved = await db
        .prepare(
          `UPDATE plans SET meta = json_set(COALESCE(meta, '{}'), '$.agentConnected', json(?), '$.agentSeenAt', ?, '$.agentCheckedAt', ?) WHERE id = ?${ifConnected ? ` AND json_extract(meta, '$.agentConnected') = 1` : ''}`,
        )
        .bind(presence.connected ? 'true' : 'false', presence.seenAt, Date.now(), id)
        .run()
      return saved.meta.changes > 0
    } catch {
      // The lease runs out on its own.
      return false
    }
  }

  /** Open dashboards and Progress pages of the owner read the plan's row again. */
  private async announce(): Promise<void> {
    const id = planIdOf(this.sql())
    if (id) await announcePlan(this.env as unknown as LiveEnv, id)
  }

  /** An agent socket opened or closed. Pages hear it at once, and the dashboard row follows. */
  private async agentsChanged(except?: WebSocket): Promise<void> {
    markAgentSeen(this.sql(), Date.now())
    const presence = this.presence(except)
    this.publishPages([{ event: 'agent', data: presence }])
    await this.savePresence(presence)
    await this.armAlarm(except)
    await this.announce()
  }

  /**
   * Tells the plan's owner, through Web Push, that the agent needs them or answered them
   * ([ADR 0046](../../docs/architecture/decisions/0046-web-push.md)). Skipped while a page has the
   * plan open: that page already shows the change. Runs after the response, and never fails a write.
   */
  private notifyOwner(trigger: PushTrigger, outbound: Outbound[]): void {
    const sql = this.sql()
    const planId = planIdOf(sql)
    const db = (this.env as unknown as { DB?: D1Database }).DB
    if (!planId || !db) return
    const pageOpen = this.ctx
      .getWebSockets()
      .some((socket) => !this.ctx.getTags(socket).includes(AGENT_TAG) && socket.readyState === OPEN)
    if (pageOpen) return
    const notices = pushNoticesFor({ planId, title: planView(sql).title, trigger, outbound })
    if (!notices.length) return
    this.ctx.waitUntil(
      (async () => {
        try {
          const owner = await db.prepare('SELECT user_id FROM plans WHERE id = ?').bind(planId).first<{ user_id: string | null }>()
          if (!owner?.user_id) return
          for (const notice of notices) await pushToAccount(db, owner.user_id, notice)
        } catch {
          // Best effort. The page shows the change when it opens.
        }
      })(),
    )
  }

  async webSocketClose(socket: WebSocket, code: number, reason: string): Promise<void> {
    try {
      socket.close(code, reason)
    } catch {
      // Already closed.
    }
    if (this.ctx.getTags(socket).includes(AGENT_TAG)) await this.agentsChanged(socket)
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    if (this.ctx.getTags(socket).includes(AGENT_TAG)) await this.agentsChanged(socket)
  }

  /** While an agent is connected, the alarm renews the dashboard lease. A plan with no agent needs no alarm. */
  private async armAlarm(except?: WebSocket): Promise<void> {
    if (this.agentSockets(except).length > 0) await this.ctx.storage.setAlarm(Date.now() + AGENT_LEASE_REFRESH_MS)
  }

  async alarm(): Promise<void> {
    migratePlan(this.sql())
    const presence = this.presence()
    if (!presence.connected) {
      // The object can restart, such as on a deploy, and never hear the agent's socket close.
      if (await this.savePresence(presence, true)) await this.announce()
      return
    }
    await this.savePresence(presence)
    await this.armAlarm()
  }

  /**
   * Open a plan that an idle alarm closed. Before 2.52.1 the alarm closed the object and left the
   * plan's D1 row running, so the plan looked open and refused every change. Nobody asked for that
   * close, and the row says so. A failed read leaves the plan as it is, and the next request tries again.
   */
  private async openIdleClosed(): Promise<void> {
    const sql = this.sql()
    if (!closedWithoutReason(sql)) return
    const id = planIdOf(sql)
    const db = (this.env as unknown as { DB?: D1Database }).DB
    if (!id || !db) return
    try {
      const row = await db
        .prepare(`SELECT status, json_extract(COALESCE(meta, '{}'), '$.deletedAt') AS deleted_at FROM plans WHERE id = ?`)
        .bind(id)
        .first<{ status: string; deleted_at: number | null }>()
      // An early version of the dashboard's delete left the row running.
      settleUnexplainedClose(sql, row?.status === 'running' && row.deleted_at == null)
    } catch (error) {
      reportError('Plan status read failed', error)
    }
  }

  async fetch(request: Request): Promise<Response> {
    // An object that was never registered has no tables. Create them before any route reads one.
    migratePlan(this.sql())
    rememberPlanId(this.sql(), request.headers.get('x-living-plan-id'))
    await this.openIdleClosed()
    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') return this.acceptSocket(request)
    return this.httpApp().fetch(request)
  }

  private async acceptSocket(request: Request): Promise<Response> {
    const sql = this.sql()
    const url = new URL(request.url)
    const actor = request.headers.get('x-living-plan-actor')
    const authorization = request.headers.get('authorization')
    const action = url.pathname.endsWith('/api/agent-events') ? 'agent' : 'read'
    if (!actorAllows(actor, authorization, sql, action)) return text(401, 'Sign in required')
    if (!planHosted(sql)) return text(404, 'Plan not found on this host.')
    if (this.ctx.getWebSockets().length >= socketLimit(sql)) {
      return text(403, `This plan is at its ${planTier(sql)} connection limit (${socketLimit(sql)}).`)
    }
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1], [action === 'agent' ? AGENT_TAG : PAGE_TAG])
    touchPlan(sql)
    // Sent before anything else can run, so a write after it reaches this socket as its own event.
    if (action === 'agent') {
      pair[1].send(JSON.stringify(agentHello(sql)))
      await this.agentsChanged()
    }
    // A page that reconnects catches up on the run, the mode, the review, and the agent it missed.
    else pair[1].send(JSON.stringify(browserHello(sql, this.presence())))
    await this.armAlarm()
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  private httpApp() {
    const sql = this.sql()
    const actorOf = (request: Request) => request.headers.get('x-living-plan-actor')
    const authorizationOf = (request: Request) => request.headers.get('authorization')
    // Ahead-of-time compilation is off because Workers reject `new Function`.
    return new Elysia({ strictPath: true, aot: false })
      .onBeforeHandle((context) => {
        rehydrateRequest(context)
      })
      .onError((context) => {
        const { code, error } = context
        // A route this object does not serve is 404, not a server error.
        if (code === 'NOT_FOUND') return text(404, 'Not found')
        if (error instanceof StaleRevision) {
          return Response.json({ revision: error.revision, ...(error.pageEdit ? { pageEdit: true, error: error.message } : {}) }, { status: 409 })
        }
        if (error instanceof PlanRoomError) {
          reportError('Plan object request failed', error)
          return text(error.status, error.message)
        }
        if (!bodyDidNotParse(context, error)) reportError('Plan object request failed', error)
        return text(500, error instanceof Error ? error.message : 'Unknown error')
      })
      .post('/internal/init', async ({ request }) => {
        const body = (await jsonBody(request)) as { token: string; title: string; mode: string; tier: string; source: string; iteration?: number }
        const result = initPlan(sql, body)
        // A tab already open on the plan follows a new review round.
        this.publish(result.outbound)
        // `review --cloud` from the agent: the owner hears the plan is ready while no page is open.
        this.notifyOwner('review', result.outbound)
        await this.armAlarm()
        return Response.json({ revision: result.revision })
      })
      // Called by the Worker after a write, to keep the dashboard row current. /internal/ is not reachable from outside.
      .get('/internal/progress', async () => {
        if (!planHosted(sql)) return Response.json({ progress: null, steps: null })
        const { mode, review } = planView(sql)
        const measured = (await planProgress(sql)) ?? { progress: null, steps: null }
        return Response.json({ ...measured, mode, outcome: (review as { decision?: unknown } | null)?.decision ?? null })
      })
      .delete('/', ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'close')) return text(401, 'Sign in required')
        closePlan(sql)
        for (const socket of this.ctx.getWebSockets()) {
          try {
            socket.close(1000, 'closed')
          } catch {
            // Already gone.
          }
        }
        return Response.json({ ok: true })
      })
      .get('/view', ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'read')) return text(401, 'Sign in required')
        if (!planHosted(sql)) return text(404, 'Plan not found on this host.')
        touchPlan(sql)
        return Response.json(planView(sql))
      })
      .put('/source', async ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'upload')) return text(401, 'Sign in required')
        const body = (await jsonBody(request)) as { markdown?: string; revision?: number; title?: string }
        const result = putSource(sql, {
          markdown: String(body.markdown ?? ''),
          revision: Number(body.revision ?? -1),
          title: body.title,
        })
        // A phase marked done in the file moves its workflow step, and the page's status with it.
        // After an approval it can also start or end the run.
        await settleRun(sql, true)
        this.publish([...result.outbound, { event: 'execution', data: await liveExecution(sql) }])
        await this.armAlarm()
        return Response.json({ revision: result.revision })
      })
      .put('/api/plan-mdx/source', async ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'edit')) return text(401, 'Sign in required')
        const body = (await jsonBody(request)) as { base?: unknown; source?: unknown; title?: unknown }
        if (typeof body.base !== 'string' || typeof body.source !== 'string') return text(400, 'source and base are required')
        const result = editSource(sql, {
          base: body.base,
          source: body.source,
          title: typeof body.title === 'string' ? body.title : undefined,
        })
        await settleRun(sql, true)
        this.publish([...result.outbound, { event: 'execution', data: await liveExecution(sql) }])
        await this.armAlarm()
        return Response.json({ source: body.source, revision: result.revision })
      })
      .put('/theme', ({ request }) => this.putNamedBlob(request, sql, 'theme'))
      .put('/git', ({ request }) => this.putNamedBlob(request, sql, 'git'))
      .post('/api/agent-events/ack', async ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'agent')) return text(401, 'Sign in required')
        const body = (await jsonBody(request)) as { ids?: string[] }
        const { delivered, outbound } = ackEvents(sql, body.ids ?? [])
        // A comment the agent received now shows in progress on open pages.
        this.publish(outbound)
        return Response.json({ ok: true, delivered })
      })
      .post('/api/interactions/:id', async ({ request, params }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'submit')) return text(401, 'Sign in required')
        const response = await this.userWrite(request, sql, 'interaction', (body) => submitInteraction(sql, params.id, body))
        // An answered step is done on the workflow too, and can end the run.
        if (response.ok) {
          await settleRun(sql)
          this.publish([{ event: 'execution', data: await liveExecution(sql) }])
        }
        return response
      })
      .post('/api/comments', async ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'submit')) return text(401, 'Sign in required')
        return this.userWrite(request, sql, 'comment', (body) => submitComment(sql, body))
      })
      .post('/api/comments/:id/reply', ({ request, params }) => this.commentAction(request, sql, params.id, 'reply'))
      .post('/api/comments/:id/address', ({ request, params }) => this.commentAction(request, sql, params.id, 'address'))
      .post('/api/comments/:id/addressing', ({ request, params }) => this.commentAction(request, sql, params.id, 'addressing'))
      .post('/api/review', async ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'submit')) return text(401, 'Sign in required')
        return this.userWrite(request, sql, 'review', (body) => submitReview(sql, body))
      })
      .post('/api/mode', async ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'upload') && !actorAllows(actorOf(request), authorizationOf(request), sql, 'submit')) {
          return text(401, 'Sign in required')
        }
        return this.userWrite(request, sql, 'mode', (body) => updateMode(sql, body), 'review')
      })
      .put('/api/execution', async ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'upload')) return text(401, 'Sign in required')
        return this.publishExecution(putExecution(sql, await jsonBody(request)))
      })
      .post('/api/execution/:action', async ({ request, params }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'upload')) return text(401, 'Sign in required')
        const action = params.action as ExecutionAction
        if (action !== 'start' && action !== 'push' && action !== 'stop') return text(404, 'Not found')
        return this.publishExecution(changeExecution(sql, action, await readJson(request)))
      })
      .get('/api/execution', async ({ request }) => {
        // The agent reads the run with its plan bearer, the page with the account.
        const actor = actorOf(request)
        const authorization = authorizationOf(request)
        if (!actorAllows(actor, authorization, sql, 'read') && !actorAllows(actor, authorization, sql, 'upload')) {
          return text(401, 'Sign in required')
        }
        touchPlan(sql)
        return Response.json(await executionView(sql))
      })
      .get('/api/snapshot', ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'read')) return text(401, 'Sign in required')
        touchPlan(sql)
        return Response.json(planSnapshot(sql))
      })
      .get('/api/plan-mdx', ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'read')) return text(401, 'Sign in required')
        const view = planView(sql)
        return Response.json({
          source: view.source,
          title: view.title,
          responses: view.responses,
          locked: executionActive(view),
          snapshots: [],
          headSnapshotId: null,
        })
      })
      .get('/api/search', ({ request }) =>
        hostedSearch({
          sql,
          db: (this.env as unknown as { DB?: D1Database }).DB,
          actor: actorOf(request),
          authorization: authorizationOf(request),
          url: new URL(request.url),
        }),
      )
      .get('/api/events', ({ request }) => {
        if (!actorAllows(actorOf(request), authorizationOf(request), sql, 'read')) return text(401, 'Sign in required')
        return Response.json({ pending: pendingEvents(sql) })
      })
  }

  /** Browsers get the run with the plan's workflow, the shape GET /api/execution returns. */
  private async publishExecution(result: { outbound: Outbound[]; body: unknown }): Promise<Response> {
    const sql = this.sql()
    // A pushed graph with every step done ends the run.
    await settleRun(sql)
    const view = await liveExecution(sql)
    this.publish([{ event: 'execution', data: view }, ...result.outbound.filter((item) => item.event !== 'execution')])
    await this.armAlarm()
    return Response.json({ ok: true, execution: view })
  }

  private async putNamedBlob(request: Request, sql: PlanSql, key: 'theme' | 'git'): Promise<Response> {
    if (!actorAllows(request.headers.get('x-living-plan-actor'), request.headers.get('authorization'), sql, 'upload')) {
      return text(401, 'Sign in required')
    }
    putBlob(sql, key, await jsonBody(request))
    await this.armAlarm()
    return Response.json({ ok: true })
  }

  private async userWrite(
    request: Request,
    sql: PlanSql,
    kind: UserMutationKind,
    apply: (body: unknown) => { outbound: Outbound[]; body: unknown },
    push?: PushTrigger,
  ): Promise<Response> {
    const body = await readJson(request)
    const result = commitUserMutation(sql, { kind, key: idempotencyKey(request), body }, apply)
    this.publish(result.outbound)
    // Only the agent, with the plan bearer, notifies. The person knows what they did.
    if (push && result.status < 300 && bearerMatches(sql, request.headers.get('authorization'))) this.notifyOwner(push, result.outbound)
    return Response.json(result.body, { status: result.status })
  }

  private async commentAction(request: Request, sql: PlanSql, commentId: string, action: string): Promise<Response> {
    if (
      !actorAllows(request.headers.get('x-living-plan-actor'), request.headers.get('authorization'), sql, 'submit') &&
      !actorAllows(request.headers.get('x-living-plan-actor'), request.headers.get('authorization'), sql, 'upload')
    ) {
      return text(401, 'Sign in required')
    }
    const kind: UserMutationKind = action === 'reply' ? 'reply' : action === 'address' ? 'address' : 'addressing'
    return this.userWrite(
      request,
      sql,
      kind,
      (body) =>
        action === 'reply'
          ? replyToComment(sql, commentId, body)
          : action === 'address'
            ? addressComment(sql, commentId, body)
            : markCommentAddressing(sql, commentId),
      action === 'reply' ? 'reply' : action === 'address' ? 'addressed' : undefined,
    )
  }
}

/** The JSON body. One that does not parse is the caller's mistake, unlike stored data that does not. */
async function jsonBody(request: Request): Promise<unknown> {
  const body = await request.text()
  try {
    return JSON.parse(body) as unknown
  } catch (error) {
    throw new InvalidBody(error instanceof Error ? error.message : 'Invalid JSON')
  }
}

async function readJson(request: Request): Promise<unknown> {
  const textBody = await request.text()
  if (!textBody.trim()) return {}
  try {
    return JSON.parse(textBody) as unknown
  } catch {
    return {}
  }
}

function idempotencyKey(request: Request): string | null {
  const key = request.headers.get('idempotency-key')?.trim()
  return key || null
}

function text(status: number, message: string): Response {
  return new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}
