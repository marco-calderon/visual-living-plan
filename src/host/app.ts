import { preparePlanSource, projectInSource } from '../planMdx/frontmatter'
import { projectChoice, renamedProject, type ProjectSummary } from '../planProject'
import { NO_STEPS, readSteps, type PlanSteps } from '../planSteps'
import { accountPlansMove, accountProjectsChange, accountProjectsCreate, accountProjectsRead, dashboardProjects, movePlans, planOwnerRenames, readProjectSettings } from './projects'
import { Elysia } from 'elysia'
import { isPlanMode, readOutcome, type ProgressFields } from '../processRecord'
import type { PlansRead } from '../mcp/listPlansTool'
import type { PlanChanges } from '../planSync'
import { parseTimeZone } from '../dashboard'
import { STORAGE_CAPS, agentSlotsFull, agentSlotsMessage, allows, normalizeTier, type Tier } from './access'
import { defaultAccountSettings, readAccountSettings, saveAccountSettings } from './accountSettings'
import { readAccountUsage } from './accountUsage'
import { announceAccount, announcePlan, connectAccount, type AccountNamespace } from './accountLive'
import { accountSearch } from './accountSearch'
import { createAuth, createCliSession, sessionFromToken, type AuthSession } from './auth'
import { listLinkedAccounts } from './linkedAccounts'
import { NO_PROGRESS, backfillDue, saveBackfillFailure, hostedAgentPresence, hostedDashboard, hostedDeleted, hostedProgress, hostedProgressPage, plansWithSteps, progressRows, stepsDue, saveHostedProgress, type HostedPlanRow } from './hostedDashboard'
import { CHANGED_PLANS_SQL, LATEST_PLAN_VERSION_SQL, PLAN_STEPS_SQL, ensurePlanVersions, listPlanVersions, publishPlanVersion, readPlanVersion, storageAfterPublish } from './planVersions'
import { formatBytes } from '../formatBytes'
import { bodyDidNotParse, rehydrateRequest } from './rehydrateRequest'
import { reportError } from './reportError'
import { requestOrigin } from './requestOrigin'
import { readIteration } from '../reviewRound'
import { handleHostedMcp, isHostedMcpPath } from './mcpHost'
import { hostedOAuthStore } from './mcpOAuthStore'
import { deletePushSubscription, hasPushSubscription, hostVapidKeys, pushToAccount, savePushSubscription } from './pushStore'
import { parseSubscription } from '../webPush'

type PlanStub = {
  fetch(request: Request): Promise<Response>
}

type PlanNamespace = {
  idFromName(name: string): unknown
  get(id: unknown): PlanStub
}

export interface HostEnv {
  DB: D1Database
  PLANS: PlanNamespace
  /** Absent in tests that do not follow live changes. */
  ACCOUNTS?: AccountNamespace
  ASSETS?: { fetch(request: Request): Promise<Response> }
  BETTER_AUTH_SECRET: string
  PUBLIC_URL?: string
  TRUSTED_ORIGINS?: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
  OAUTH_PROXY_SECRET?: string
}

const ID = /^[A-Za-z0-9_-]{8,80}$/

export function originFor(request: Request, env: HostEnv): string {
  return requestOrigin(request, env.PUBLIC_URL, env.TRUSTED_ORIGINS)
}

export function createAuthFor(env: HostEnv, request: Request) {
  return createAuth(env, originFor(request, env))
}

/** HTTP routes for the hosted app. WebSocket upgrades stay outside this app so the Durable Object socket is not copied into a new Response. Ahead-of-time compilation is off because Workers reject `new Function`. */
export function createHostApp(env: HostEnv, options: { auth?: (request: Request) => ReturnType<typeof createAuth> } = {}) {
  const authFor = options.auth ?? ((request: Request) => createAuthFor(env, request))
  return new Elysia({ strictPath: true, aot: false })
    .onBeforeHandle((context) => {
      rehydrateRequest(context)
    })
    .onError((context) => {
      const { code, error } = context
      if (code === 'NOT_FOUND') return text(404, 'Not found')
      if (!bodyDidNotParse(context, error)) reportError('Host request failed', error)
      return text(500, error instanceof Error ? error.message : 'Unknown error')
    })
    .get('/api/health', () => ({ ok: true }))
    .get('/api/account', ({ request }) => accountRead(request, env, authFor(request)))
    .get('/api/account/settings', ({ request }) => accountSettingsRead(request, env, authFor(request)))
    .put('/api/account/settings', ({ request }) => accountSave(request, env, authFor(request)))
    .get('/api/account/usage', ({ request }) => accountUsageApi(request, env, authFor(request)))
    .get('/api/account/search', ({ request }) => accountSearchApi(request, env, authFor(request)))
    .get('/api/account/dashboard', ({ request }) =>
      accountDashboardApi(request, env, authFor(request), originFor(request, env)),
    )
    .get('/api/account/changes', ({ request }) => accountChangesApi(request, env, authFor(request), originFor(request, env)))
    .get('/api/account/progress', ({ request }) => accountProgressApi(request, env, authFor(request), originFor(request, env)))
    .get('/api/account/agents', ({ request }) => accountAgents(request, env, authFor(request)))
    .get('/api/account/push', ({ request }) => accountPushRead(request, env, authFor(request)))
    .put('/api/account/push', ({ request }) => accountPushSave(request, env, authFor(request)))
    .delete('/api/account/push', ({ request }) => accountPushDelete(request, env, authFor(request)))
    .post('/api/account/push/test', ({ request }) => accountPushTest(request, env, authFor(request)))
    .delete('/api/account/agents', ({ request }) => revokeAccountAgents(request, env, authFor(request)))
    .delete('/api/account/agents/:clientId', ({ request, params }) =>
      revokeAccountAgents(request, env, authFor(request), params.clientId),
    )
    .delete('/api/account/plans/:planId', ({ request, params }) =>
      deleteAccountPlan(request, env, authFor(request), params.planId),
    )
    .put('/api/account/plans/:planId/project', ({ request, params }) =>
      moveAccountPlan(request, env, authFor(request), params.planId),
    )
    .get('/api/account/projects', ({ request }) => accountProjectsApi(request, env, authFor(request)))
    .put('/api/account/projects', ({ request }) => accountProjectsApi(request, env, authFor(request)))
    .post('/api/account/projects', ({ request }) => accountProjectsApi(request, env, authFor(request)))
    .put('/api/account/projects/plans', ({ request }) => accountProjectsApi(request, env, authFor(request), accountPlansMove))
    .post('/api/plans', ({ request }) => registerPlan(request, env, authFor(request), originFor(request, env)))
    .get('/api/plans/:planId/versions', ({ request, params }) => hostedPlanVersions(request, env, params.planId))
    .get('/api/auth/cli-session', ({ request }) => cliSession(request, env, authFor(request), new URL(request.url)))
    .post('/api/account/cli-token', ({ request }) => cliToken(request, env, authFor(request), originFor(request, env)))
    .get('/plans/:planId/view/:sig', ({ params }) => retiredViewLink(params.planId))
    .get('/plans/:planId/document', ({ request, params }) =>
      planDocument(request, env, authFor(request), params.planId, 'latest'),
    )
    .get('/plans/:planId/versions/:seq/document', ({ request, params }) =>
      planDocument(request, env, authFor(request), params.planId, versionSeq(params.seq)),
    )
    .all('/plans/:planId', ({ request, params }) => forwardPlan(request, env, authFor(request), params.planId, '/'))
    .all('/plans/:planId/*', ({ request, params }) => {
      const rest = params['*'] ? `/${params['*']}` : '/'
      return forwardPlan(request, env, authFor(request), params.planId, rest)
    })
}

export async function handleHostRequest(request: Request, env: HostEnv): Promise<Response> {
  if (!env.BETTER_AUTH_SECRET) return text(500, 'BETTER_AUTH_SECRET is not set.')
  if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') return upgradeSocket(request, env)
  const url = new URL(request.url)
  if (url.pathname.startsWith('/api/auth/') && !url.pathname.startsWith('/api/auth/cli-session')) {
    return createAuthFor(env, request).handler(request)
  }
  // The MCP server and its OAuth routes read the raw body, so they stay outside the Elysia app.
  if (isHostedMcpPath(url.pathname)) {
    const answered = await handleHostedMcp(request, env)
    if (answered) return answered
  }
  return createHostApp(env).fetch(request)
}

/**
 * Web Push for this account ([ADR 0046](../../docs/architecture/decisions/0046-web-push.md)).
 * GET returns the host's VAPID key, made on first use, and whether `endpoint` is subscribed.
 */
async function accountPushRead(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  try {
    const keys = await hostVapidKeys(env.DB, originFor(request, env))
    const endpoint = new URL(request.url).searchParams.get('endpoint')
    const subscribed = endpoint ? await hasPushSubscription(env.DB, session.user.id, endpoint) : false
    return Response.json({ publicKey: keys?.publicKey ?? null, subscribed })
  } catch (error) {
    reportError('Notifications read failed', error)
    return text(500, 'Could not read notifications.')
  }
}

async function accountPushSave(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  const subscription = parseSubscription(await request.json().catch(() => null))
  if (!subscription) return text(400, 'Invalid push subscription.')
  await savePushSubscription(env.DB, session.user.id, subscription)
  return Response.json({ ok: true })
}

async function accountPushDelete(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  const body = (await request.json().catch(() => null)) as { endpoint?: unknown } | null
  if (typeof body?.endpoint !== 'string') return text(400, 'endpoint is required.')
  await deletePushSubscription(env.DB, session.user.id, body.endpoint)
  return Response.json({ ok: true })
}

/** Sends a test notice to every browser on this account. */
async function accountPushTest(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  const result = await pushToAccount(env.DB, session.user.id, {
    title: 'Living Plan',
    body: 'Notifications are on. You will hear when an agent needs you.',
    tag: 'test',
    url: '/dashboard',
  })
  return Response.json(result)
}

/** MCP agents signed in to this account, for the account page. */
async function accountAgents(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  const agents = await hostedOAuthStore(env.DB).listAgents(session.user.id, Date.now())
  return Response.json({ url: `${originFor(request, env)}/mcp`, agents })
}

/** Sign one MCP agent, or every one, out of this account. */
async function revokeAccountAgents(
  request: Request,
  env: HostEnv,
  auth: ReturnType<typeof createAuth>,
  clientId?: string,
): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  const revoked = await hostedOAuthStore(env.DB).revokeAgents(session.user.id, clientId)
  if (clientId && revoked === 0) return text(404, 'No agent with that client id is signed in.')
  return Response.json({ ok: true, revoked })
}

async function upgradeSocket(request: Request, env: HostEnv): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname === '/api/account/live') {
    const session = await readSession(createAuthFor(env, request), request, env.DB)
    return session ? connectAccount(env, session.user.id, request) : text(401, 'Sign in required')
  }
  const planMatch = /^\/plans\/([A-Za-z0-9_-]{8,80})(\/.*)?$/.exec(url.pathname)
  if (!planMatch?.[1]) return text(404, 'Not found')
  const rest = planMatch[2] && planMatch[2] !== '/' ? planMatch[2] : '/'
  return forwardPlan(request, env, createAuthFor(env, request), planMatch[1], rest)
}

/** A page opened before 2.56 still asks here. Later ones build every period from `/api/account/changes`. */
async function accountDashboardApi(
  request: Request,
  env: HostEnv,
  auth: ReturnType<typeof createAuth>,
  origin: string,
): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  const params = new URL(request.url).searchParams
  const period = params.get('period')
  const timeZone = parseTimeZone(params.get('tz'))
  const selected = period === 'week' || period === 'month' ? period : 'day'
  let rows: HostedPlanRow[]
  let projects: ProjectSummary[]
  try {
    rows = await listHostedPlanRows(env, session.user.id)
    projects = await dashboardProjects(env.DB, session.user.id, rows)
  } catch (error) {
    reportError('Dashboard read failed', error)
    return text(500, 'Could not read the dashboard.')
  }
  return Response.json({ ...hostedDashboard(await backfillHostedPlans(env, session.user.id, rows), selected, origin, Date.now(), timeZone), projects })
}

/** Every open plan of the account, and those finished in the last 30 days, each with its steps. For a page opened before 2.56. */
async function accountProgressApi(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>, origin: string): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  let rows: HostedPlanRow[]
  try {
    rows = progressRows(await listHostedPlanRows(env, session.user.id, PLAN_STEPS_SQL))
  } catch (error) {
    reportError('Progress read failed', error)
    return text(500, 'Could not read the progress of your plans.')
  }
  return Response.json(hostedProgressPage(await backfillPlanSteps(env, rows), origin))
}

/**
 * The account's plans that changed after the number the device has, for the copy it keeps
 * ([ADR 0053](../../docs/architecture/decisions/0053-changed-plans.md)). A device without a copy, or
 * with the copy of another account or database, gets every plan.
 */
async function accountChangesApi(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>, origin: string): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  const userId = session.user.id
  const params = new URL(request.url).searchParams
  const asked = Number(params.get('after'))
  const known = params.get('account') === userId && Number.isSafeInteger(asked) && asked > 0 ? asked : 0
  let changed: ChangedRows
  let settings: Awaited<ReturnType<typeof readProjectSettings>>
  let agents: string[] | null
  try {
    changed = await listChangedPlanRows(env, userId, known)
    settings = await readProjectSettings(env.DB, userId)
    agents = changed.full ? null : await connectedPlans(env.DB, userId)
  } catch (error) {
    reportError('Plan changes read failed', error)
    return text(500, 'Could not read your plans.')
  }
  const listed = changed.rows.filter((row) => !hostedDeleted(row.meta))
  const rows = await backfillHostedPlans(env, userId, await backfillPlanSteps(env, listed))
  const plans = plansWithSteps(rows, origin)
  const body: PlanChanges = {
    account: userId,
    seq: changed.seq,
    full: changed.full,
    plans,
    agents: agents ?? plans.filter((plan) => plan.agentConnected).map((plan) => plan.id),
    removed: changed.full ? [] : changed.rows.filter((row) => hostedDeleted(row.meta)).map((row) => row.id),
    created: settings.created,
    looks: settings.looks,
    measuring: stepsDue(rows).length,
  }
  return Response.json(body, { headers: { 'cache-control': 'no-store' } })
}

/**
 * The plans an agent holds now. A lease that runs out writes nothing, so no change tells a device
 * about it, and every answer lists these instead.
 */
async function connectedPlans(db: D1Database, userId: string): Promise<string[]> {
  const listed = await db
    .prepare(`SELECT id, meta FROM plans WHERE user_id = ? AND json_extract(meta, '$.agentConnected') = 1 AND status = 'running'`)
    .bind(userId)
    .all<{ id: string; meta: string }>()
  return (listed.results ?? []).filter((row) => hostedAgentPresence(row.meta).agentConnected).map((row) => row.id)
}

type ChangedRows = { rows: HostedPlanRow[]; seq: number; full: boolean }

/** The number is read before the rows, so a change between the two is read again next time and never missed. */
async function listChangedPlanRows(env: HostEnv, userId: string, after: number): Promise<ChangedRows> {
  let seq = 0
  try {
    seq = (await env.DB.prepare('SELECT seq FROM plan_changes WHERE user_id = ?').bind(userId).first<{ seq: number }>())?.seq ?? 0
  } catch (error) {
    // Before migration 0005 there are no numbers, so every read is a full one.
    if (!/no such table/i.test(error instanceof Error ? error.message : '')) throw error
  }
  if (after === 0 || after > seq) return { rows: await listHostedPlanRows(env, userId, PLAN_STEPS_SQL), seq, full: true }
  if (after === seq) return { rows: [], seq, full: false }
  const listed = await env.DB.prepare(CHANGED_PLANS_SQL).bind(userId, after).all<HostedPlanRow>()
  return { rows: listed.results ?? [], seq, full: false }
}

async function accountSearchApi(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  return accountSearch(env.DB, session.user.id, new URL(request.url))
}

/**
 * Delete a plan from the account dashboard. The plan closes and its saved versions are removed, so
 * the account's storage goes down. The row stays, marked deleted, so the id is never reused.
 */
async function deleteAccountPlan(
  request: Request,
  env: HostEnv,
  auth: ReturnType<typeof createAuth>,
  planId: string,
): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  if (!ID.test(planId)) return text(404, 'Plan not found')
  const result = await env.DB.prepare(
    `UPDATE plans SET meta = json_set(COALESCE(meta, '{}'), '$.deletedAt', ?) WHERE id = ? AND user_id = ?`,
  )
    .bind(Date.now(), planId, session.user.id)
    .run()
  if (!result.meta?.changes) return text(404, 'Plan not found')
  // A plan that is already closed, or whose object is gone, still frees its storage.
  await planFetch(env, planId, new Request(request.url, { method: 'DELETE' }), '/', 'account').catch(() => undefined)
  await env.DB.prepare(`UPDATE plans SET status = 'executed', ended_at = COALESCE(ended_at, ?) WHERE id = ?`).bind(Date.now(), planId).run()
  await ensurePlanVersions(env.DB)
  await env.DB.prepare('DELETE FROM plan_versions WHERE plan_id = ?').bind(planId).run()
  await announceAccount(env, session.user.id)
  return Response.json({ ok: true })
}

/**
 * Move one plan to a project on the account dashboard. The dashboard itself moves plans with
 * `/api/account/projects/plans`; a page an installed app kept from before 2.53 still asks here.
 */
async function moveAccountPlan(
  request: Request,
  env: HostEnv,
  auth: ReturnType<typeof createAuth>,
  planId: string,
): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  if (!ID.test(planId)) return text(404, 'Plan not found')
  const choice = projectChoice(await request.json().catch(() => null))
  if (choice === undefined) return text(400, 'project must be a name or null')
  if ((await movePlans(env.DB, session.user.id, { ids: [planId], choice })).length === 0) return text(404, 'Plan not found')
  await announceAccount(env, session.user.id)
  return Response.json({ ok: true, project: choice || null })
}

async function accountProjectsApi(
  request: Request,
  env: HostEnv,
  auth: ReturnType<typeof createAuth>,
  write = request.method === 'POST' ? accountProjectsCreate : accountProjectsChange,
): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  if (request.method === 'GET') return accountProjectsRead(env.DB, session.user.id)
  const response = await write(env.DB, session.user.id, await request.json().catch(() => null))
  if (response.ok) await announceAccount(env, session.user.id)
  return response
}

/** Every plan of the account with its steps, and the looks of its projects, for `list_plans`. It measures nothing, so it writes nothing. */
export async function accountPlans(env: HostEnv, userId: string, origin: string): Promise<PlansRead> {
  const rows = await listHostedPlanRows(env, userId, PLAN_STEPS_SQL)
  return { plans: plansWithSteps(rows, origin), looks: (await readProjectSettings(env.DB, userId)).looks }
}

async function listHostedPlanRows(env: HostEnv, userId: string, sql = LATEST_PLAN_VERSION_SQL): Promise<HostedPlanRow[]> {
  try {
    await ensurePlanVersions(env.DB)
    const listed = await env.DB.prepare(sql).bind(userId).all<HostedPlanRow>()
    return listed.results ?? []
  } catch {
    const listed = await env.DB.prepare(
      'SELECT id, title, mode, ended_at, started_at, heartbeat_at, meta FROM plans WHERE user_id = ? ORDER BY started_at DESC',
    )
      .bind(userId)
      .all<Omit<HostedPlanRow, 'version_seq' | 'version_title' | 'version_at'>>()
    return (listed.results ?? []).map((row) => ({
      ...row,
      version_seq: null,
      version_title: null,
      version_at: null,
    }))
  }
}

/** A plan saved before the versions table existed still has its document on the Durable Object. */
async function backfillHostedPlans(env: HostEnv, userId: string, rows: HostedPlanRow[]): Promise<HostedPlanRow[]> {
  const filled: HostedPlanRow[] = []
  for (const source of rows) {
    let row = source
    // A backfill that fails is saved on the row and skipped for an hour, so a plan whose object
    // cannot answer does not cost a Durable Object request and a D1 write on every refresh.
    if (row.version_seq == null && backfillDue(row.meta, 'versionBackfillFailedAt')) {
      const version = await rememberPlanVersion(env, userId, row.id, row.title).catch(() => null)
      if (version) row = { ...row, version_seq: version.seq, version_title: version.title, version_at: version.createdAt }
      else row = { ...row, meta: (await saveBackfillFailure(env.DB, row.id, 'versionBackfillFailedAt')) ?? row.meta }
    }
    // A plan last written before progress was saved is measured once here, then kept on its row.
    if (!hostedProgress(row.meta) && backfillDue(row.meta, 'progressBackfillFailedAt')) {
      const measured = await syncPlanProgress(env, row.id)
      if (measured) row = { ...row, meta: JSON.stringify({ ...parseMeta(row.meta), ...measured.progress }) }
      else row = { ...row, meta: (await saveBackfillFailure(env.DB, row.id, 'progressBackfillFailedAt')) ?? row.meta }
    }
    filled.push(row)
  }
  return filled
}

/** Plans one read measures. The page reads again until none is left. */
const STEPS_BACKFILL_LIMIT = 12

/** A plan last written before steps were saved is measured once here, then kept on its row. */
async function backfillPlanSteps(env: HostEnv, rows: HostedPlanRow[]): Promise<HostedPlanRow[]> {
  const due = stepsDue(rows).slice(0, STEPS_BACKFILL_LIMIT)
  const filled = new Map(
    await Promise.all(
      due.map(async (row): Promise<[string, HostedPlanRow]> => {
        const measured = await syncPlanProgress(env, row.id)
        const meta = measured
          ? JSON.stringify({ ...parseMeta(row.meta), ...measured.progress, steps: measured.steps })
          : ((await saveBackfillFailure(env.DB, row.id, 'stepsBackfillFailedAt')) ?? row.meta)
        return [row.id, { ...row, meta }]
      }),
    ),
  )
  return rows.map((row) => filled.get(row.id) ?? row)
}

function parseMeta(meta: string | null | undefined): Record<string, unknown> {
  try {
    const parsed = JSON.parse(meta ?? '{}') as unknown
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

/**
 * Measure the plan on its object and save the result on the D1 row the dashboard reads.
 * A write to the plan passes `usedAt`; a backfill does not, because nobody used the plan.
 * `source` is a version just published, whose project is saved with the progress.
 * Best effort: a failure leaves the last saved progress and never fails the write that called it.
 */
export async function syncPlanProgress(env: HostEnv, planId: string, usedAt?: number, source?: string): Promise<{ progress: ProgressFields; steps: PlanSteps } | null> {
  try {
    const stub = env.PLANS.get(env.PLANS.idFromName(planId))
    const response = await stub.fetch(new Request('https://plan.internal/internal/progress'))
    if (!response.ok) return null
    const body = (await response.json()) as { progress?: ProgressFields | null; steps?: unknown; mode?: unknown; outcome?: unknown }
    // A source that does not parse is saved as no progress, so the dashboard does not measure it again on every load.
    const progress = body.progress ?? NO_PROGRESS
    const steps = readSteps(body.steps) ?? NO_STEPS
    let project = source === undefined ? undefined : projectInSource(source)
    // Saved under the name it has now, so the dashboard does not look up renames on every read.
    if (project) project = renamedProject(project, await planOwnerRenames(env.DB, planId))
    const review = isPlanMode(body.mode) ? { mode: body.mode, outcome: readOutcome(body.outcome) } : undefined
    await saveHostedProgress(env.DB, planId, progress, usedAt, project, steps, review)
    return { progress, steps }
  } catch {
    return null
  }
}

/** Writes that can change what the lists show of a plan: how far along it is, its mode, and its verdict. */
function changesRow(method: string, rest: string): boolean {
  if (method === 'POST' && rest.startsWith('/api/interactions/')) return true
  if (method === 'POST' && /^\/api\/(mode|review)\/?$/.test(rest)) return true
  if (method === 'POST' && /^\/api\/execution\/(start|push|stop)\/?$/.test(rest)) return true
  return method === 'PUT' && (rest === '/api/execution' || rest === '/api/execution/')
}

async function rememberPlanVersion(
  env: HostEnv,
  userId: string,
  planId: string,
  title: string | null,
): Promise<{ seq: number; title: string; createdAt: number } | null> {
  const viewResponse = await planFetch(env, planId, new Request('https://plan.internal/view'), '/view', 'account')
  if (!viewResponse.ok) return null
  const view = (await viewResponse.json()) as { title?: unknown; source?: unknown }
  if (typeof view.source !== 'string') return null
  const storedTitle = typeof view.title === 'string' && view.title.trim() ? view.title : title || 'Living plan'
  return publishPlanVersion(env.DB, { planId, userId, title: storedTitle, source: view.source })
}

async function accountRead(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  const settings = await readAccountSettings(env.DB, session.user.id)
  return Response.json({
    user: {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name || session.user.email,
      tier: normalizeTier(session.user.tier),
    },
    settings,
    accounts: await listLinkedAccounts(env.DB, session.user.id),
    // A page reads its plans from `/api/account/changes`. The CLI wants them here.
    // Left out, not empty: a page opened before 2.56 would drop its saved plans for an empty list.
    ...(new URL(request.url).searchParams.get('plans') === 'none' ? {} : { plans: await listOpenPlans(env, session.user.id) }),
  })
}

/** Appearance only. Plan pages read this instead of the whole account. */
async function accountSettingsRead(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  return Response.json({ settings: await readAccountSettings(env.DB, session.user.id) })
}

async function accountUsageApi(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  try {
    await ensurePlanVersions(env.DB)
    return Response.json(await readAccountUsage(env.DB, session.user.id, session.user.tier))
  } catch (error) {
    reportError('Storage usage read failed', error)
    return text(500, 'Could not read storage usage.')
  }
}

async function accountSave(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  const patch = await request.json().catch(() => null)
  const settings = await saveAccountSettings(env.DB, session.user.id, patch)
  return Response.json({ settings })
}

async function listOpenPlans(env: HostEnv, userId: string): Promise<Array<{ id: string; title: string; mode: string }>> {
  const listed = await env.DB.prepare(
    'SELECT id, title, mode FROM plans WHERE user_id = ? AND status = ? ORDER BY started_at DESC',
  )
    .bind(userId, 'running')
    .all<{ id: string; title: string; mode: string }>()
  return listed.results ?? []
}

async function cliSession(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>, url: URL): Promise<Response> {
  const redirect = url.searchParams.get('redirect') ?? ''
  if (!isLoopback(redirect)) return text(400, 'The sign-in callback must be on this machine.')
  const session = await readSession(auth, request, env.DB)
  if (!session) return Response.redirect(new URL(`/login?cli=${encodeURIComponent(redirect)}`, url.origin).toString(), 302)
  const target = new URL(redirect)
  target.searchParams.set('token', session.session.token)
  return Response.redirect(target.toString(), 302)
}

/**
 * Mint a session of its own for a terminal that cannot open a browser. The
 * person copies it into `live-plan account login --token`. It is separate from
 * the browser session, so signing out in the browser leaves the terminal
 * signed in. A cross-site page cannot read this response, so the POST alone
 * does not leak a token.
 */
async function cliToken(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>, origin: string): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return text(401, 'Sign in required')
  const minted = await createCliSession(env.DB, session.user.id)
  return Response.json({ token: minted.token, url: origin, expiresAt: minted.expiresAt })
}

/** The review round `review --cloud --iteration N` asked for. Anything that is not a whole number of 1 or more is dropped. */
function roundOf(value: unknown): number | undefined {
  const round = readIteration(value)
  return round === 'invalid' ? undefined : round
}

async function registerPlan(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>, origin: string): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  if (!session || !allows('account', 'register')) return text(401, 'Sign in required')
  const body = (await request.json().catch(() => null)) as RegisterPlanBody | null
  if (!body) return text(400, 'Missing plan')
  return registerPlanFor(env, session.user, body, origin)
}

export type RegisterPlanBody = { cloudId?: string; mode?: string; title?: string; markdown?: string; iteration?: unknown }

/**
 * Register a plan on an account, or open one of its plans again. The CLI's `serve --cloud` and the
 * MCP `serve_plan` tool both come here.
 */
export async function registerPlanFor(
  env: HostEnv,
  user: { id: string; tier?: unknown },
  body: RegisterPlanBody,
  origin: string,
): Promise<Response> {
  const tier = normalizeTier(user.tier)
  const cloudId = body.cloudId && ID.test(body.cloudId) ? body.cloudId : crypto.randomUUID()
  const existing = await env.DB.prepare('SELECT id, user_id, token, status FROM plans WHERE id = ?').bind(cloudId).first<{
    id: string
    user_id: string
    token: string
    status: string
  }>()
  if (existing && existing.user_id !== user.id) return text(409, 'That plan belongs to another account.')
  // Registering takes no slot, but refuse early when the agent this plan is for could not connect.
  const slots = await agentSlots(env.DB, user.id, cloudId)
  if (agentSlotsFull(tier, slots.listening, slots.holdsSlot)) return text(402, agentSlotsMessage(tier))
  const full = await storageRefusal(env.DB, tier, {
    planId: cloudId,
    userId: user.id,
    title: body.title?.slice(0, 200) || 'Living plan',
    source: body.markdown ?? '',
  })
  if (full) return full
  const token = existing?.token ?? randomToken()
  const mode = body.mode === 'review' || body.mode === 'comment' ? body.mode : 'watch'
  const title = body.title?.slice(0, 200) || 'Living plan'
  const now = Date.now()
  if (existing) {
    await env.DB.prepare(
      `UPDATE plans SET status = 'running', ended_at = NULL, title = ?, mode = ?, heartbeat_at = ?, meta = json_remove(json_set(COALESCE(meta, '{}'), '$.tier', ?), '$.deletedAt') WHERE id = ?`,
    )
      .bind(title, mode, now, tier, cloudId)
      .run()
  } else {
    await env.DB.prepare(
      `INSERT INTO plans (id, user_id, token, title, mode, status, plan_path, started_at, ended_at, heartbeat_at, meta)
       VALUES (?, ?, ?, ?, ?, 'running', NULL, ?, NULL, ?, ?)`,
    )
      .bind(cloudId, user.id, token, title, mode, now, now, JSON.stringify({ tier }))
      .run()
  }
  const stub = env.PLANS.get(env.PLANS.idFromName(cloudId))
  const init = await stub.fetch(
    new Request('https://plan.internal/internal/init', {
      method: 'POST',
      headers: { 'x-living-plan-id': cloudId },
      body: JSON.stringify({ token, title, mode, tier, source: body.markdown ?? '', iteration: roundOf(body.iteration) }),
    }),
  )
  if (!init.ok) {
    // The row is written, so the lists show the plan all the same.
    await announceAccount(env, user.id)
    return text(init.status, await init.text())
  }
  const payload = (await init.json()) as { revision?: number }
  await syncPlanProgress(env, cloudId, Date.now(), body.markdown ?? '')
  await publishPlanVersion(env.DB, {
    planId: cloudId,
    userId: user.id,
    title,
    source: body.markdown ?? '',
  }).catch(() => undefined)
  await announceAccount(env, user.id)
  return Response.json({
    plan: { id: cloudId, url: `${origin}/plans/${cloudId}/`, token, mode },
    revision: payload.revision ?? 0,
  })
}

/** Old signed view links no longer grant access. Send them to the plan, which asks for the owner's sign-in, and drop the old cookie. */
function retiredViewLink(planId: string): Response {
  const headers = new Headers({ location: `/plans/${planId}/` })
  headers.append('set-cookie', 'living_plan_view=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0')
  return new Response(null, { status: 302, headers })
}

type PlanAccess = { actor: PlanActor; signedIn: boolean; exists: boolean }
type PlanActor = 'account' | 'viewer' | ''

/**
 * The role this request has on a plan. Only the owning account has access.
 * Sharing will return 'viewer' here for an account the owner added. The plan object already limits a viewer to read and submit.
 */
async function planAccess(session: AuthSession | null, env: HostEnv, planId: string): Promise<PlanAccess> {
  if (!session) return { actor: '', signedIn: false, exists: false }
  const row = await env.DB.prepare('SELECT user_id FROM plans WHERE id = ?').bind(planId).first<{ user_id: string }>()
  return { actor: row && row.user_id === session.user.id ? 'account' : '', signedIn: true, exists: Boolean(row) }
}

/** The answer to a page request from someone with no role on the plan. */
function pageRefusal({ signedIn, exists }: PlanAccess): Response {
  if (!signedIn) return text(401, 'Sign in required')
  return exists ? text(403, 'This plan belongs to another account.') : text(404, 'Plan not found.')
}

async function forwardPlan(
  request: Request,
  env: HostEnv,
  auth: ReturnType<typeof createAuth>,
  planId: string,
  rest: string,
): Promise<Response> {
  const session = await readSession(auth, request, env.DB)
  const { actor } = await planAccess(session, env, planId)
  const account = actor === 'account'
  if (request.method === 'DELETE') {
    if (!account && !bearerHeader(request)) return text(401, 'Sign in required')
    // The owner closes with the account. Anyone else must hold the plan bearer, which the object checks.
    const closed = await planFetch(env, planId, request, '/', account ? 'account' : '')
    if (!closed.ok) return closed
    await env.DB.prepare(`UPDATE plans SET status = 'executed', ended_at = ? WHERE id = ?`).bind(Date.now(), planId).run()
    await announcePlan(env, planId)
    return Response.json({ ok: true })
  }
  if (request.method === 'PUT' && (rest === '/source' || rest === '/source/')) {
    return publishSource(request, env, planId, actor)
  }
  if (request.method === 'PUT' && rest === '/api/plan-mdx/source') {
    if (!account) return text(401, 'Sign in required')
    return publishPageEdit(request, env, planId, actor)
  }
  // An agent stream takes one of the account's slots. Checked only for a caller with credentials,
  // so the object still answers 401 to anyone else.
  if (request.method === 'GET' && isAgentStream(rest) && (account || bearerHeader(request))) {
    const refused = await agentSlotRefusal(env, planId)
    if (refused) return refused
  }
  const response = await planFetch(env, planId, request, rest || '/', actor)
  if (response.ok && changesRow(request.method, rest)) {
    await syncPlanProgress(env, planId, Date.now())
    await announcePlan(env, planId)
  }
  return response
}

export type HostedPlanPage = {
  title: string
  source: string
  mode: string
  revision: number
  responses: unknown
  comments: unknown
  review: unknown
  /** The live run, so the page opens showing it. */
  execution: { active?: boolean } | null
    owner: boolean
    email: string
    name: string
  accent: string
  pageWidth: 'default' | 'wide' | 'full'
  diffsTheme: string
  wrapCode: boolean
  settings: Awaited<ReturnType<typeof readAccountSettings>>
}

/** The Start pages call these loaders outside the Elysia app, and Start answers 500 without logging what a loader threw. */
async function reported<T>(where: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (error) {
    reportError(where, error)
    throw error
  }
}

/** Plan document and session for the signed-in owner. */
export async function hostedPlanPage(request: Request, env: HostEnv, planId: string): Promise<Response> {
  const loaded = await reported('Plan page load failed', () => loadHostedPlan(request, env, planId))
  if (loaded instanceof Response) return loaded
  return Response.json(loaded)
}

async function loadHostedPlan(request: Request, env: HostEnv, planId: string): Promise<HostedPlanPage | Response> {
  const origin = originFor(request, env)
  const auth = createAuth(env, origin)
  const session = await readSession(auth, request, env.DB)
  const access = await planAccess(session, env, planId)
  const { actor } = access
  const account = actor === 'account'
  if (!actor) return pageRefusal(access)
  const viewResponse = await planFetch(env, planId, request, '/view', actor)
  if (!viewResponse.ok) return viewResponse
  const view = (await viewResponse.json()) as {
    title: string
    source: string
    mode: string
    revision?: number
    responses: unknown
    comments: unknown
    review: unknown
    theme: { accent?: string } | null
    execution?: { active?: boolean } | null
  }
  const settings = account && session ? await readAccountSettings(env.DB, session.user.id) : defaultAccountSettings()
  return {
    title: view.title,
    source: view.source,
    mode: view.mode,
    revision: view.revision ?? 0,
    responses: view.responses,
    comments: view.comments,
    review: view.review,
    execution: view.execution ?? null,
    owner: account,
    email: session?.user.email ?? '',
    name: session?.user.name || session?.user.email || '',
    accent: account ? settings.accent : view.theme?.accent || '#0f766e',
    pageWidth: account ? settings.pageWidth : 'default',
    diffsTheme: account ? settings.diffsTheme : 'pierre',
    wrapCode: account ? settings.wrapCode : false,
    settings,
  }
}

export async function publishSource(request: Request, env: HostEnv, planId: string, actor: string): Promise<Response> {
  const raw = await request.text()
  let body: { markdown?: unknown; title?: unknown }
  try {
    body = JSON.parse(raw) as { markdown?: unknown; title?: unknown }
  } catch {
    return text(400, 'Missing plan')
  }
  const row = await env.DB.prepare('SELECT p.user_id, p.title, u.tier FROM plans p LEFT JOIN user u ON u.id = p.user_id WHERE p.id = ?')
    .bind(planId)
    .first<{ user_id: string; title: string | null; tier: unknown }>()
  const title = (typeof body.title === 'string' && body.title.trim() ? body.title : row?.title || 'Living plan').slice(0, 200)
  // Checked before the plan object takes the edit, so the page and the saved versions stay the same document.
  if (row && typeof body.markdown === 'string') {
    const full = await storageRefusal(env.DB, normalizeTier(row.tier), { planId, userId: row.user_id, title, source: body.markdown })
    if (full) return full
  }
  const forwarded = await planFetch(
    env,
    planId,
    new Request(request.url, { method: 'PUT', headers: request.headers, body: raw }),
    '/source',
    actor,
  )
  if (!forwarded.ok || typeof body.markdown !== 'string') return forwarded
  await syncPlanProgress(env, planId, Date.now(), body.markdown)
  if (!row) return forwarded
  await publishPlanVersion(env.DB, { planId, userId: row.user_id, title, source: body.markdown }).catch(() => undefined)
  if (typeof body.title === 'string' && body.title.trim()) {
    await env.DB.prepare('UPDATE plans SET title = ? WHERE id = ?').bind(title, planId).run()
  }
  await announceAccount(env, row.user_id)
  return forwarded
}

/**
 * The owner published an edit from the page editor. Like an agent upload it is checked against the
 * storage limit first and becomes a saved version, so the versions menu lists it.
 */
async function publishPageEdit(request: Request, env: HostEnv, planId: string, actor: string): Promise<Response> {
  const raw = await request.text()
  let body: { base?: unknown; source?: unknown }
  try {
    body = JSON.parse(raw) as { base?: unknown; source?: unknown }
  } catch {
    return text(400, 'source and base are required')
  }
  if (typeof body.source !== 'string' || typeof body.base !== 'string') return text(400, 'source and base are required')
  const row = await env.DB.prepare('SELECT p.user_id, p.title, u.tier FROM plans p LEFT JOIN user u ON u.id = p.user_id WHERE p.id = ?')
    .bind(planId)
    .first<{ user_id: string; title: string | null; tier: unknown }>()
  if (!row) return text(404, 'Plan not found on this host.')
  const declared = preparePlanSource(body.source).meta.title
  const title = (typeof declared === 'string' && declared.trim() ? declared : row.title || 'Living plan').slice(0, 200)
  const full = await storageRefusal(env.DB, normalizeTier(row.tier), { planId, userId: row.user_id, title, source: body.source })
  if (full) return full
  const forwarded = await planFetch(
    env,
    planId,
    new Request(request.url, { method: 'PUT', headers: request.headers, body: JSON.stringify({ base: body.base, source: body.source, title }) }),
    '/api/plan-mdx/source',
    actor,
  )
  if (!forwarded.ok) return forwarded
  await syncPlanProgress(env, planId, Date.now(), body.source)
  await publishPlanVersion(env.DB, { planId, userId: row.user_id, title, source: body.source }).catch(() => undefined)
  if (title !== row.title) await env.DB.prepare('UPDATE plans SET title = ? WHERE id = ?').bind(title, planId).run()
  await announceAccount(env, row.user_id)
  return forwarded
}

async function planOwner(request: Request, env: HostEnv, auth: ReturnType<typeof createAuth>, planId: string): Promise<boolean> {
  const session = await readSession(auth, request, env.DB)
  if (!session) return false
  const row = await env.DB.prepare('SELECT user_id FROM plans WHERE id = ?').bind(planId).first<{ user_id: string }>()
  return Boolean(row && row.user_id === session.user.id)
}

async function planDocument(
  request: Request,
  env: HostEnv,
  auth: ReturnType<typeof createAuth>,
  planId: string,
  seq: number | 'latest',
): Promise<Response> {
  if (!(await planOwner(request, env, auth, planId))) return text(401, 'Sign in required')
  let version = await readPlanVersion(env.DB, planId, seq).catch(() => null)
  if (!version && seq === 'latest') {
    const row = await env.DB.prepare('SELECT user_id, title FROM plans WHERE id = ?')
      .bind(planId)
      .first<{ user_id: string; title: string | null }>()
    if (row) await rememberPlanVersion(env, row.user_id, planId, row.title).catch(() => null)
    version = await readPlanVersion(env.DB, planId, 'latest').catch(() => null)
  }
  if (!version) return text(404, 'This plan has no saved version.')
  const filename = `${version.title.replace(/[^\w.-]+/g, '-').replace(/^-|-$/g, '') || 'plan'}.v${version.seq}.plan.md`
  return new Response(version.source, {
    headers: {
      'content-type': 'text/markdown; charset=utf-8',
      'content-disposition': `inline; filename="${filename}"`,
      'cache-control': 'no-store',
    },
  })
}

function versionSeq(value: string): number {
  return /^[1-9]\d{0,8}$/.test(value) ? Number(value) : 0
}

/** One saved version with the owner's page settings, for the read-only version page. */
export function hostedPlanVersionPage(request: Request, env: HostEnv, planId: string, seq: string): Promise<Response> {
  return reported('Plan version page load failed', () => loadHostedPlanVersion(request, env, planId, seq))
}

async function loadHostedPlanVersion(request: Request, env: HostEnv, planId: string, seq: string): Promise<Response> {
  const origin = originFor(request, env)
  const auth = createAuth(env, origin)
  const session = await readSession(auth, request, env.DB)
  const access = await planAccess(session, env, planId)
  if (!session || access.actor !== 'account') return pageRefusal(access)
  const number = versionSeq(seq)
  const version = number ? await readPlanVersion(env.DB, planId, number) : null
  if (!version) return text(404, 'This version is not saved.')
  const settings = await readAccountSettings(env.DB, session.user.id)
  return Response.json({
    planId,
    seq: version.seq,
    title: version.title,
    source: version.source,
    createdAt: version.createdAt,
    email: session.user.email,
    name: session.user.name || session.user.email,
    accent: settings.accent,
    pageWidth: settings.pageWidth,
    diffsTheme: settings.diffsTheme,
    wrapCode: settings.wrapCode,
  })
}

async function versionsForPlan(env: HostEnv, planId: string): Promise<Array<{ seq: number; title: string; createdAt: number }>> {
  let versions = await listPlanVersions(env.DB, planId).catch(() => [])
  if (versions.length > 0) return versions
  const row = await env.DB.prepare('SELECT user_id, title FROM plans WHERE id = ?')
    .bind(planId)
    .first<{ user_id: string; title: string | null }>()
  if (row) await rememberPlanVersion(env, row.user_id, planId, row.title).catch(() => null)
  versions = await listPlanVersions(env.DB, planId).catch(() => [])
  return versions
}

/** Version list for the Start history page. */
export async function hostedPlanVersions(request: Request, env: HostEnv, planId: string): Promise<Response> {
  const origin = originFor(request, env)
  const auth = createAuth(env, origin)
  const session = await readSession(auth, request, env.DB)
  if (!session || !(await planOwner(request, env, auth, planId))) return text(401, 'Sign in required')
  const versions = await versionsForPlan(env, planId)
  return Response.json({
    title: versions[0]?.title ?? 'Living plan',
    planId,
    versions,
    name: session.user.name || session.user.email,
  })
}

export async function planFetch(env: HostEnv, planId: string, request: Request, path: string, actor: string): Promise<Response> {
  const target = new URL(path, 'https://plan.internal')
  // Keep the query, so a read such as /api/search?q=... reaches the object intact.
  target.search = new URL(request.url).search
  // Routes under /internal/ are for this Worker only. They do not check a caller.
  if (isInternalPath(target.pathname)) return text(404, 'Not found')
  const headers = new Headers(request.headers)
  headers.delete('x-living-plan-actor')
  if (actor) headers.set('x-living-plan-actor', actor)
  // The object saves its plan id, so it can keep agent presence on the dashboard row.
  headers.set('x-living-plan-id', planId)
  const stub = env.PLANS.get(env.PLANS.idFromName(planId))
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD'
  return stub.fetch(new Request(target.toString(), hasBody ? { method: request.method, headers, body: request.body } : { method: request.method, headers }))
}

export async function readSession(auth: ReturnType<typeof createAuth>, request: Request, db: D1Database): Promise<AuthSession | null> {
  const session = await auth.api.getSession({ headers: request.headers })
  if (session?.user && session.session) return session as AuthSession
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')
  if (!match?.[1]) return null
  return sessionFromToken(db, match[1])
}

function isInternalPath(pathname: string): boolean {
  let decoded: string
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return true
  }
  const path = new URL(decoded.toLowerCase(), 'https://plan.internal').pathname
  return path === '/internal' || path.startsWith('/internal/')
}

/** 413 when this publish would take the account past its storage limit. */
async function storageRefusal(
  db: D1Database,
  tier: Tier,
  input: { planId: string; userId: string; title: string; source: string },
): Promise<Response | null> {
  const { used, after } = await storageAfterPublish(db, input)
  const cap = STORAGE_CAPS[tier]
  if (after <= cap || after <= used) return null
  return text(
    413,
    `This ${tier} account can store ${formatBytes(cap)} of plan versions and has ${formatBytes(used)}. Delete plans you no longer need, then publish again.`,
  )
}

function isAgentStream(rest: string): boolean {
  return rest === '/api/agent-events' || rest === '/api/agent-events/'
}

/**
 * How many of the account's other plans have an agent listening, and whether this plan already
 * does. Presence is the lease each plan object renews on its row, so a lost close frees its slot
 * once the lease runs out.
 */
async function agentSlots(db: D1Database, userId: string, planId: string, now = Date.now()): Promise<{ listening: number; holdsSlot: boolean }> {
  const listed = await db
    .prepare(`SELECT id, meta FROM plans WHERE user_id = ? AND status = 'running'`)
    .bind(userId)
    .all<{ id: string; meta: string | null }>()
  let listening = 0
  let holdsSlot = false
  for (const row of listed.results ?? []) {
    if (!hostedAgentPresence(row.meta, now).agentConnected) continue
    if (row.id === planId) holdsSlot = true
    else listening += 1
  }
  return { listening, holdsSlot }
}

export async function agentSlotRefusal(env: HostEnv, planId: string): Promise<Response | null> {
  const row = await env.DB.prepare(
    `SELECT p.user_id, u.tier FROM plans p LEFT JOIN user u ON u.id = p.user_id WHERE p.id = ?`,
  )
    .bind(planId)
    .first<{ user_id: string; tier: unknown }>()
  if (!row) return null
  const tier: Tier = normalizeTier(row.tier)
  const slots = await agentSlots(env.DB, row.user_id, planId)
  return agentSlotsFull(tier, slots.listening, slots.holdsSlot) ? text(402, agentSlotsMessage(tier)) : null
}

function bearerHeader(request: Request): boolean {
  return /^Bearer\s+\S+$/i.test(request.headers.get('authorization') ?? '')
}

function randomToken(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function isLoopback(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')
  } catch {
    return false
  }
}

function text(status: number, message: string): Response {
  return new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}
