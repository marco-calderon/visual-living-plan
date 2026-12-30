import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import { Elysia } from 'elysia'
import { buildDashboard, lastUsedAt, listedFrom, parsePeriod, periodRange } from './dashboard'
import { renderDashboardPage } from './dashboardPage'
import { loadClientAssets } from './assets'
import { localProgress } from './progressPlans'
import { assertBodyLimit, html, HttpError, jsonBody } from './http'
import {
  DASHBOARD_PLAN_LIMIT,
  DASHBOARD_VERSIONS_PER_PLAN,
  SearchRequestError,
  dashboardSearchParams,
  searchPlans,
} from './planSearch'
import { acceptClientLog, installServiceLogCapture, readLogs, recordLog, recordUnexpectedError } from './serviceLog'
import { bindElysia } from './httpServer'
import { archivePlanFile, archivedPlanPath, isPathInside } from './planArchive'
import { createPlanHost, type PlanHost } from './planHost'
import { LOOK_ERROR, lookBeside, lookChange, looksRenamed, withLook } from './projectLook'
import { findProject, joinsProject, listProjects, newProject, planProjectChange, plansMove, projectChange, projectChoice, projectName, reclaimProject } from './planProject'
import { registerPlanRoutes } from './planRoutes'
import { createMcpEndpoint, type McpEndpoint } from './mcp/endpoint'
import { choosePlanOpen, rememberPageOpened } from './openedPages'
import { openUrl, type OpenedIn } from './openUrl'
import { guardRequest } from './requestGuard'
import { readClientAsset } from './planSession'
import { authorizeLan, cookieValue, currentPeer, grantLanEntry, LAN_COOKIE } from './lanAccess'
import { readLanEnabled, readLanSecret } from './lanConfig'
import { attachLanPublisher, type LanPublisher } from './mdnsPublish'
import { registryBindUrl } from './registryClient'
import { DEFAULT_REGISTRY_HOST, STALE_MS } from './registryConstants'
import { registryDatabasePath, registryPlansDir, registryStartingPath, writeRegistryLock } from './registryLock'
import { renderRegistryPage } from './registryPage'
import { openRegistryStore, type RegistryStore, type RunWindow } from './registryStore'
import type { GitSnapshot, PlanRecord, ProcessRecord, ReviewOutcome } from './processRecord'
import { emptyGitSnapshot, finishedPlan, readProgress, runningPlan, type ProgressFields } from './processRecord'

export type RegistryServer = {
  url: string
  port: number
  host: string
  token: string
  home: string
  publishing: boolean
  close: () => Promise<void>
}

const ID_PATTERN = /^[A-Za-z0-9_-]{8,80}$/

function authorized(request: Request, token: string): boolean {
  const header = request.headers.get('authorization')
  if (!header) return false
  const expected = Buffer.from(`Bearer ${token}`)
  const actual = Buffer.from(header)
  if (actual.length !== expected.length) return false
  return timingSafeEqual(actual, expected)
}

function clip(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.slice(0, max)
}

function requireText(value: unknown, max: number): string | null {
  return clip(value, max)
}

function httpUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = new URL(value.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if ((url.pathname === '/' || url.pathname === '') && !url.search && !url.hash) return url.origin
    return url.toString()
  } catch {
    return null
  }
}

function parseGit(value: unknown): GitSnapshot {
  if (!value || typeof value !== 'object') return emptyGitSnapshot()
  const git = value as Partial<GitSnapshot>
  const changedPaths = Array.isArray(git.changedPaths)
    ? git.changedPaths
        .filter((entry): entry is string => typeof entry === 'string')
        .map((entry) => entry.slice(0, 300))
        .slice(0, 12)
    : []
  const snapshot: GitSnapshot = {
    isRepo: Boolean(git.isRepo),
    root: clip(git.root, 500),
    repo: clip(git.repo, 200),
    branch: clip(git.branch, 200),
    commit: clip(git.commit, 80),
    dirty: Boolean(git.dirty),
    ahead: Number.isFinite(Number(git.ahead)) ? Math.max(0, Math.round(Number(git.ahead))) : 0,
    behind: Number.isFinite(Number(git.behind)) ? Math.max(0, Math.round(Number(git.behind))) : 0,
    changedFiles: Number.isFinite(Number(git.changedFiles))
      ? Math.max(0, Math.round(Number(git.changedFiles)))
      : changedPaths.length,
    changedPaths,
    summary: clip(git.summary, 400) ?? '',
  }
  if (!snapshot.isRepo) return emptyGitSnapshot(snapshot.summary || 'not a git repository')
  return snapshot
}

function parseRegistration(body: unknown, now: number): (ProcessRecord & Partial<ProgressFields>) | { error: string } {
  if (!body || typeof body !== 'object') return { error: 'Expected a JSON object' }
  const raw = body as Record<string, unknown>
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (!ID_PATTERN.test(id)) return { error: 'Invalid process id' }
  const pid = Number(raw.pid)
  if (!Number.isInteger(pid) || pid <= 0) return { error: 'Invalid pid' }
  const port = Number(raw.port)
  if (!Number.isInteger(port) || port <= 0 || port > 65_535) return { error: 'Invalid port' }
  const mode = raw.mode === 'review' ? 'review' : raw.mode === 'comment' ? 'comment' : raw.mode === 'watch' ? 'watch' : null
  if (!mode) return { error: 'Invalid mode' }
  const title = requireText(raw.title, 200)
  const planPath = requireText(raw.planPath, 1000)
  const directory = requireText(raw.directory, 1000)
  const cwd = requireText(raw.cwd, 1000)
  const url = httpUrl(raw.url)
  const host = requireText(raw.host, 255)
  if (!title || !planPath || !directory || !cwd || !url || !host) {
    return { error: 'title, planPath, directory, cwd, url, and host are required' }
  }
  const pendingCount = Number(raw.pendingCount)
  return {
    id,
    pid,
    title,
    summary: clip(raw.summary, 500),
    agent: clip(raw.agent, 200),
    project: projectName(raw.project),
    mode,
    planPath,
    directory,
    cwd,
    url,
    host,
    port,
    startedAt: now,
    heartbeatAt: now,
    pendingCount: Number.isFinite(pendingCount) ? Math.max(0, Math.round(pendingCount)) : 0,
    executionActive: Boolean(raw.executionActive),
    executionStep: clip(raw.executionStep, 200),
    git: parseGit(raw.git),
    ...readProgress(raw),
  }
}

function parsePulse(body: unknown): {
  title?: string
  summary?: string | null
  agent?: string | null
  project?: string | null
  pendingCount?: number
  executionActive?: boolean
  executionStep?: string | null
  git?: GitSnapshot
} & Partial<ProgressFields> {
  if (!body || typeof body !== 'object') return {}
  const raw = body as Record<string, unknown>
  const pulse: ReturnType<typeof parsePulse> = { ...readProgress(raw) }
  const title = clip(raw.title, 200)
  if (title) pulse.title = title
  if ('summary' in raw) pulse.summary = clip(raw.summary, 500)
  if ('agent' in raw) pulse.agent = clip(raw.agent, 200)
  if ('project' in raw) pulse.project = projectName(raw.project)
  if ('pendingCount' in raw && Number.isFinite(Number(raw.pendingCount))) {
    pulse.pendingCount = Math.max(0, Math.round(Number(raw.pendingCount)))
  }
  if ('executionActive' in raw) pulse.executionActive = Boolean(raw.executionActive)
  if ('executionStep' in raw) pulse.executionStep = clip(raw.executionStep, 200)
  if ('git' in raw) pulse.git = parseGit(raw.git)
  return pulse
}

function routeId(value: string | undefined): string | null {
  if (!value) return null
  try {
    const id = decodeURIComponent(value)
    return ID_PATTERN.test(id) ? id : null
  } catch {
    return null
  }
}

export async function startRegistryServer(options: {
  home: string
  host?: string
  port?: number
  token?: string
  staleMs?: number
  version?: string
  /** Test seam. Production reads the socket address captured when the request was accepted. */
  resolvePeer?: (request: Request) => string | null
  /** Skip mDNS. Tests set this so a LAN-enabled home does not open UDP 5353. */
  advertise?: boolean
  /** Test seam. Production opens a plan the MCP `serve_plan` tool serves, the first time only, as `serve` does. */
  openPage?: (url: string) => Promise<OpenedIn | null | void>
}): Promise<RegistryServer> {
  installServiceLogCapture()
  const host = options.host ?? DEFAULT_REGISTRY_HOST
  const token = options.token ?? randomBytes(24).toString('hex')
  const lanEnabled = await readLanEnabled(options.home)
  const lanSecret = lanEnabled ? await readLanSecret(options.home) : null
  const staleMs = options.staleMs ?? STALE_MS
  const store: RegistryStore = await openRegistryStore(registryDatabasePath(options.home))
  const plansDir = registryPlansDir(options.home)
  const page = renderRegistryPage()
  const originBox = { current: '' }

  async function remember(record: PlanRecord): Promise<void> {
    const stored = await archivePlanFile(plansDir, record.id, record.planPath)
    store.saveRun(stored ? { ...record, storedPath: stored } : record)
  }

  const planHost: PlanHost = await createPlanHost({
    store,
    serviceToken: token,
    getOrigin: () => originBox.current,
    onFinish: remember,
  })

  const mcp: McpEndpoint = createMcpEndpoint({
    home: options.home,
    planHost,
    planUrl: (id) => `${originBox.current.replace(/\/$/, '')}/plans/${id}/`,
    openPage: options.openPage ?? ((url) => openPageOnce(url, options.home)),
    projects: () => ({ ...projectList(), renames: store.projectRenames() }),
    planProject: (id) => planHost.namedProject(id),
    version: options.version ?? '0.0.0',
  })
  const peerOf = (request: Request): string => (options.resolvePeer ? (options.resolvePeer(request) ?? '') : currentPeer())
  // The MCP and OAuth handlers read the body themselves.
  const mcpRoute = async ({ request, set }: { request: Request; set: { status?: number | string } }) => {
    const response = await mcp.handle(request, peerOf(request))
    if (response) return response
    set.status = 404
    return { error: 'Not found' }
  }

  function openPlans(): PlanRecord[] {
    // Plans deleted from the dashboard keep their rows. They are only left out here.
    const deleted = store.deletedPlanIds()
    const open = [...planHost.dashboardRecords(), ...store.list().map((record) => runningPlan(record))]
    return open.filter((record) => !deleted.has(record.id))
  }

  function dashboardPlans(window?: RunWindow): PlanRecord[] {
    return [...openPlans(), ...store.listRuns(window)]
  }

  const readLocalPlans = localProgress()

  /** Every plan and run on this computer, whatever period the dashboard shows. */
  function projectPlans() {
    const now = Date.now()
    return dashboardPlans().map((record) => ({
      id: record.id,
      project: record.project ?? null,
      usedAt: lastUsedAt(record, now),
      open: record.status === 'running',
    }))
  }

  const projectList = () => listProjects(projectPlans(), store.createdProjects())

  /** Save the project the person chose for these plans and their finished runs. Returns the ids that moved. */
  function movePlans(ids: string[], choice: string): string[] {
    // Not a plan that another tab deleted a moment ago.
    const listed = new Set(projectPlans().map((plan) => plan.id))
    const moved = ids.filter((id) => listed.has(id) && store.setProject(id, choice))
    if (choice && moved.length > 0) endRename(choice)
    return moved
  }

  /** The person uses this name again, so a rename away from it ends for plans to come. The open ones it moved stay where the person sees them. */
  function endRename(name: string): void {
    const before = store.projectRenames()
    const renames = reclaimProject(name, before)
    if (!renames) return
    const key = name.toLowerCase()
    for (const open of planHost.listRecords()) {
      const { named, chosen } = planHost.namedProject(open.id)
      if (!chosen && named?.toLowerCase() === key) store.setProject(open.id, before.get(key) ?? '')
    }
    store.saveProjectRenames(renames)
  }

  const app = registerPlanRoutes(
    new Elysia({ strictPath: true })
      .onBeforeHandle(({ request, set }) => {
        set.headers['cache-control'] = 'no-store'
        const url = new URL(request.url)
        const peer = peerOf(request)
        const guard = guardRequest({
          method: request.method,
          host: request.headers.get('host'),
          origin: request.headers.get('origin'),
          peer,
          bindHost: host,
        })
        if (guard.action === 'deny') {
          set.status = 403
          return { error: guard.reason }
        }
        const decision = authorizeLan({
          enabled: lanEnabled,
          secret: lanSecret,
          method: request.method,
          pathname: url.pathname,
          peer,
          cookie: cookieValue(request.headers.get('cookie'), LAN_COOKIE),
          querySecret: url.searchParams.get('lan'),
        })
        if (decision.action === 'deny') {
          set.status = 401
          return { error: 'Unauthorized' }
        }
        if (decision.setCookie) set.headers['set-cookie'] = decision.setCookie
      })
      .onError(({ code, error, set, request }) => {
        if (error instanceof HttpError) {
          set.status = error.status
          if (error.status >= 500) recordUnexpectedError(error, request)
          return { error: error.message }
        }
        if (code === 'NOT_FOUND') {
          set.status = 404
          return { error: 'Not found' }
        }
        set.status = 500
        recordUnexpectedError(error, request)
        return { error: error instanceof Error ? error.message : 'Unknown error' }
      })
      .all('/mcp', mcpRoute, { parse: 'none' })
      .all('/oauth/*', mcpRoute, { parse: 'none' })
      .all('/.well-known/*', mcpRoute, { parse: 'none' })
      .get('/api/mcp/agents', ({ request, set }) => {
        if (!authorized(request, token)) {
          set.status = 401
          return { error: 'Unauthorized' }
        }
        return { url: `${originBox.current.replace(/\/$/, '')}/mcp`, agents: mcp.store.listGrants() }
      })
      .delete('/api/mcp/agents', ({ request, set }) => {
        if (!authorized(request, token)) {
          set.status = 401
          return { error: 'Unauthorized' }
        }
        return { ok: true, revoked: mcp.store.revoke() }
      })
      .delete('/api/mcp/agents/:clientId', ({ request, params, set }) => {
        if (!authorized(request, token)) {
          set.status = 401
          return { error: 'Unauthorized' }
        }
        const revoked = mcp.store.revoke(String(params.clientId ?? ''))
        if (!revoked) set.status = 404
        return revoked ? { ok: true, revoked } : { error: 'No agent with that id' }
      })
      .get('/dashboard', async () => html(renderDashboardPage((await loadClientAssets()) ?? undefined)))
      .get('/api/dashboard', ({ request, set }) => {
        const period = parsePeriod(new URL(request.url).searchParams.get('period') ?? 'day')
        if (!period) {
          set.status = 400
          return { error: 'period must be day, week, or month' }
        }
        store.prune({ staleMs })
        const now = Date.now()
        const range = periodRange(period, now)
        return { ...buildDashboard(dashboardPlans(range), period, now), projects: projectList().projects }
      })
      // The address of the Progress page, which became the dashboard.
      .get('/progress', ({ redirect }) => redirect('/dashboard'))
      .get('/api/progress', async () => {
        store.prune({ staleMs })
        const now = Date.now()
        const listed = [...openPlans(), ...store.listRunsWithSteps({ from: listedFrom(now), to: now })]
        const { plans, measuring } = await readLocalPlans(listed, (id) => planHost.planSteps(id))
        return {
          plans,
          measuring,
          created: store.createdProjects(),
          looks: store.projectLooks(),
          projects: projectList().projects,
        }
      })
      .get('/api/dashboard/search', ({ request }) => {
        let params: ReturnType<typeof dashboardSearchParams>
        try {
          params = dashboardSearchParams(new URL(request.url))
        } catch (error) {
          if (error instanceof SearchRequestError) throw new HttpError(error.status, error.message)
          throw error
        }
        store.prune({ staleMs })
        // The dashboard lists open plans first, then finished runs. One plan can have several runs.
        const listed = new Map<string, PlanRecord>()
        for (const record of dashboardPlans()) if (!listed.has(record.id)) listed.set(record.id, record)
        const records = [...listed.values()]
        const perPlan = params.version === 'all' ? DASHBOARD_VERSIONS_PER_PLAN : 1
        // searchPlans reads at most DASHBOARD_PLAN_LIMIT plans and reports the rest as truncated.
        const documents = store.planDocuments(
          records.slice(0, DASHBOARD_PLAN_LIMIT).map((record) => record.id),
          perPlan,
        )
        return searchPlans({
          ...params,
          plans: records.map((record) => ({
            planId: record.id,
            title: record.title,
            project: record.project,
            url: record.status === 'running' ? record.url || null : null,
            documents: documents.get(record.id) ?? [],
          })),
        })
      })
      .delete('/api/dashboard/plans/:id', ({ params, set }) => {
        const id = routeId(params.id)
        if (!id || !store.softDelete(id)) {
          set.status = 404
          return { error: 'Plan not found' }
        }
        return { ok: true }
      })
      .put('/api/dashboard/plans/:id/project', async ({ params, request, set }) => {
        const id = routeId(params.id)
        const choice = projectChoice(await request.json().catch(() => null))
        if (choice === undefined) {
          set.status = 400
          return { error: 'project must be a name or null' }
        }
        if (!id || movePlans([id], choice).length === 0) {
          set.status = 404
          return { error: 'Plan not found' }
        }
        return { ok: true, project: choice || null }
      }, { parse: 'none' })
      .get('/api/dashboard/projects', () => {
        store.prune({ staleMs })
        return projectList()
      })
      .post('/api/dashboard/projects', async ({ request, set }) => {
        const body = await request.json().catch(() => null)
        const asked = newProject(body)
        if ('error' in asked) {
          set.status = 400
          return asked
        }
        const look = lookBeside(body)
        if (look === null) {
          set.status = 400
          return { error: LOOK_ERROR }
        }
        const taken = findProject(asked.name, projectList().projects)
        if (taken) {
          set.status = 409
          return { error: 'This project already exists', name: taken.name }
        }
        endRename(asked.name)
        store.saveCreatedProjects([...store.createdProjects(), asked.name])
        if (look) store.saveProjectLooks(withLook(store.projectLooks(), asked.name, look))
        set.status = 201
        return { ok: true, name: asked.name }
      }, { parse: 'none' })
      .put('/api/dashboard/projects/plans', async ({ request, set }) => {
        const move = plansMove(await request.json().catch(() => null))
        if ('error' in move) {
          set.status = 400
          return move
        }
        const plans = movePlans(move.ids, move.choice)
        if (plans.length === 0) {
          set.status = 404
          return { error: 'Plan not found' }
        }
        return { ok: true, project: move.choice || null, plans }
      }, { parse: 'none' })
      .put('/api/dashboard/projects', async ({ request, set }) => {
        const body = await request.json().catch(() => null)
        const looking = lookChange(body)
        if (looking) {
          if ('error' in looking) {
            set.status = 400
            return looking
          }
          const found = findProject(looking.project, projectList().projects)
          if (!found) {
            set.status = 404
            return { error: 'Project not found' }
          }
          store.saveProjectLooks(withLook(store.projectLooks(), looking.project, looking.look))
          return { ok: true, name: found.name }
        }
        const change = projectChange(body)
        if ('error' in change) {
          set.status = 400
          return change
        }
        const look = lookBeside(body)
        if (look === null) {
          set.status = 400
          return { error: LOOK_ERROR }
        }
        const listed = projectPlans()
        const created = store.createdProjects()
        const { projects } = listProjects(listed, created)
        const planned = planProjectChange(change, projects, store.projectRenames(), created)
        if (planned.status === 'missing') {
          set.status = 404
          return { error: 'Project not found' }
        }
        if (planned.status === 'taken') {
          set.status = 409
          return { error: 'Another project has this name', name: planned.name }
        }
        const moved = listed.filter((plan) => plan.project?.toLowerCase() === planned.key)
        store.pinProject(planned.key, planned.choice, moved.filter((plan) => plan.open).map((plan) => plan.id), {
          ...planned,
          looks: looksRenamed(store.projectLooks(), change.project, planned.choice || null, joinsProject(change, projects), look),
        })
        return { ok: true, name: planned.choice || null, plans: new Set(moved.map((plan) => plan.id)).size }
      }, { parse: 'none' })
      .get('/api/plans', () => {
        store.prune({ staleMs })
        return { plans: dashboardPlans() }
      })
      .get('/archive/:id', async ({ params, set }) => {
        const id = routeId(params.id)
        const target = id ? archivedPlanPath(plansDir, id) : null
        if (!target || !isPathInside(plansDir, target)) {
          set.status = 404
          return { error: 'Archived plan not found' }
        }
        try {
          const body = await readFile(target)
          return new Response(body, {
            headers: {
              'content-type': 'text/markdown; charset=utf-8',
              'cache-control': 'no-store',
            },
          })
        } catch {
          set.status = 404
          return { error: 'Archived plan not found' }
        }
      })
      .get('/lan/*', ({ params, request, set }) => {
        if (!lanEnabled) {
          set.status = 404
          return { error: 'Not found' }
        }
        const presented = String(params['*'] ?? '').replace(/\/$/, '')
        if (!presented || presented.includes('/')) {
          set.status = 404
          return { error: 'Not found' }
        }
        const next = new URL(request.url).searchParams.get('next')
        const decision = grantLanEntry(presented, lanSecret, next)
        if (decision.action === 'deny') {
          set.status = 401
          return { error: 'Unauthorized' }
        }
        return new Response(null, {
          status: 302,
          headers: {
            location: decision.location,
            'set-cookie': decision.setCookie,
            'cache-control': 'no-store',
          },
        })
      })
      .get('/api/health', () => ({
        ok: true,
        pid: process.pid,
        processes: store.list().length + planHost.listRecords().length,
        version: options.version ?? null,
      }))
      .get('/api/logs', async ({ request, set }) => {
        const result = await readLogs(request)
        set.status = result.status
        return result.body
      })
      .post('/api/logs', async ({ request, body, set }) => {
        assertBodyLimit(request, 16_384)
        const result = await acceptClientLog(jsonBody(body, true))
        set.status = result.status
        return result.body
      })
      .get('/client/*', async ({ params, set }) => {
        try {
          const response = await readClientAsset(String(params['*'] ?? ''))
          if (!response) {
            set.status = 404
            return { error: 'Asset not found' }
          }
          return response
        } catch (error) {
          if (error instanceof HttpError) {
            set.status = error.status
            return { error: error.message }
          }
          throw error
        }
      })
      .post('/api/plans', async ({ request, body, set }) => {
        if (!authorized(request, token)) {
          set.status = 401
          return { error: 'Unauthorized' }
        }
        assertBodyLimit(request)
        const payload = jsonBody(body, true) as Record<string, unknown>
        const planPath = requireText(payload.planPath, 1000)
        const mode = payload.mode === 'review' ? 'review' : payload.mode === 'comment' ? 'comment' : payload.mode === 'watch' ? 'watch' : null
        if (!planPath || !mode) {
          set.status = 400
          return { error: 'planPath and mode are required' }
        }
        const iteration = Number(payload.iteration)
        try {
          const hosted = await planHost.register({
            planPath,
            mode,
            iteration: Number.isFinite(iteration) ? iteration : undefined,
            cwd: requireText(payload.cwd, 1000) ?? undefined,
            configPath: requireText(payload.configPath, 1000) ?? undefined,
          })
          return { ok: true, plan: hosted }
        } catch (error) {
          const code = error && typeof error === 'object' && 'code' in error ? error.code : ''
          set.status = code === 'ENOENT' ? 404 : 400
          return { error: error instanceof Error ? error.message : 'Unable to open plan' }
        }
      })
      .delete('/api/plans/:id', async ({ request, params, set }) => {
        if (!authorized(request, token)) {
          set.status = 401
          return { error: 'Unauthorized' }
        }
        const id = routeId(params.id)
        if (!id) {
          set.status = 404
          return { error: 'Not found' }
        }
        const removed = await planHost.closePlan(id)
        if (!removed) {
          set.status = 404
          return { error: 'Not found' }
        }
        return { ok: true }
      })
      .get('/', () => html(page))
      .get('/api/processes', () => {
        store.prune({ staleMs })
        return {
          status: 'ok',
          processes: [...planHost.listRecords(), ...store.list()],
        }
      })
      .post('/api/processes', async ({ request, body, set }) => {
        if (!authorized(request, token)) {
          set.status = 401
          return { error: 'Unauthorized' }
        }
        assertBodyLimit(request)
        const parsed = parseRegistration(jsonBody(body, true), Date.now())
        if ('error' in parsed) {
          set.status = 400
          return parsed
        }
        const existing = store.get(parsed.id)
        store.upsert(existing ? { ...parsed, startedAt: existing.startedAt } : parsed)
        // A plan that registers again shows on the dashboard again.
        store.restore(parsed.id)
        await archivePlanFile(plansDir, parsed.id, parsed.planPath)
        return { ok: true, process: store.get(parsed.id) }
      })
      .post('/api/processes/:id/heartbeat', ({ request, params, body, set }) => {
        if (!authorized(request, token)) {
          set.status = 401
          return { error: 'Unauthorized' }
        }
        assertBodyLimit(request)
        const id = routeId(params.id)
        if (!id) {
          set.status = 404
          return { error: 'Not found' }
        }
        const updated = store.heartbeat(id, {
          at: Date.now(),
          ...parsePulse(jsonBody(body, false)),
        })
        if (!updated) {
          set.status = 404
          return { error: 'Not registered' }
        }
        return { ok: true, process: updated }
      })
      .delete('/api/processes/:id', async ({ request, params, body, set }) => {
        if (!authorized(request, token)) {
          set.status = 401
          return { error: 'Unauthorized' }
        }
        assertBodyLimit(request)
        const id = routeId(params.id)
        if (!id) {
          set.status = 404
          return { error: 'Not found' }
        }
        const existing = store.get(id)
        if (existing) {
          const payload = jsonBody(body, false) as { outcome?: unknown }
          const outcome: ReviewOutcome | null =
            payload.outcome === 'approve' || payload.outcome === 'deny' || payload.outcome === 'iterate'
              ? payload.outcome
              : null
          await remember(finishedPlan(existing, 'executed', outcome))
        }
        store.remove(id)
        return { ok: true }
      }),
    {
      hosted: true,
      resolve: (id) => (id ? planHost.getSession(id) : undefined),
      authorizeAgent: (request, session) => planHost.authorize(request, session),
    },
  )

  let bound: ReturnType<typeof bindElysia>
  try {
    bound = bindElysia(app, host, options.port ?? 0)
  } catch (error) {
    await mcp.close()
    await planHost.close()
    store.close()
    throw error
  }

  const url = registryBindUrl({ host, port: bound.port })
  originBox.current = url
  await writeRegistryLock(options.home, {
    pid: process.pid,
    port: bound.port,
    host,
    url,
    token,
    startedAt: Date.now(),
    version: options.version,
  })
  await rm(registryStartingPath(options.home), { force: true })

  const lan: LanPublisher = await attachLanPublisher({
    enabled: lanEnabled,
    advertise: options.advertise !== false,
    bindHost: host,
    port: bound.port,
    home: options.home,
  })

  const timer = setInterval(() => {
    try {
      store.prune({ staleMs })
    } catch (error) {
      void recordLog({
        level: 'warn',
        message: 'Could not prune stale plans',
        detail: error instanceof Error ? error.message : undefined,
        source: 'server',
      }).catch(() => undefined)
    }
  }, 5_000)
  timer.unref()

  return {
    url,
    port: bound.port,
    host,
    token,
    home: options.home,
    publishing: lan.publishing,
    async close() {
      clearInterval(timer)
      await lan.stop()
      const { readRegistryLock, registryLockPath } = await import('./registryLock')
      const lock = await readRegistryLock(options.home)
      if (lock?.pid === process.pid) {
        await rm(registryLockPath(options.home), { force: true })
      }
      await mcp.close()
      await planHost.close()
      store.close()
      await bound.stop()
    },
  }
}

/** Open a plan page the MCP `serve_plan` tool served, once per machine, as `serve` does. */
/** Open a plan page the first time this machine sees it. Resolves where it opened, or null when it was opened before. */
async function openPageOnce(url: string, home: string): Promise<OpenedIn | null> {
  const choice = await choosePlanOpen(url, { noOpen: false, forceOpen: false }, home).catch(() => 'open' as const)
  if (choice === 'skip') return null
  const openedIn = await openUrl(url)
  await rememberPageOpened(url, home).catch(() => undefined)
  return openedIn
}
