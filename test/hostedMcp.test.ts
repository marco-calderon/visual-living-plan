import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Database } from 'bun:sqlite'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { handleHostRequest, type HostEnv } from '../src/host/app.ts'
import { hostedOAuthStore } from '../src/host/mcpOAuthStore.ts'
import { usedSince } from '../src/dashboard.ts'
import { waitOnPlan } from '../src/host/mcpTools.ts'
import type { ProgressPlan } from '../src/planSteps.ts'
import { TASKS_EXTENSION } from '../src/mcp/waitTasks.ts'
import { resultJson, rpc, settleTask } from './mcpTasksRpc.ts'

const ORIGIN = 'https://plan.example'
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback'

/** D1 over bun:sqlite with the Worker's migrations applied. */
function d1(): D1Database {
  const sqlite = new Database(':memory:')
  for (const name of ['0001_auth.sql', '0002_user_settings.sql', '0003_plan_versions.sql', '0004_one_schema.sql', '0005_plan_changes.sql']) {
    sqlite.exec(readFileSync(new URL(`../src/migrations/${name}`, import.meta.url), 'utf8'))
  }
  const statementFor = (sql: string, values: unknown[] = []) => {
    const statement = sqlite.prepare(sql)
    return {
      bind: (...next: unknown[]) => statementFor(sql, next),
      async first<T>() {
        return (statement.get(...(values as never[])) as T | null) ?? null
      },
      async all<T>() {
        return { results: statement.all(...(values as never[])) as T[], meta: { changes: 0 } }
      },
      async run() {
        const result = statement.run(...(values as never[]))
        return { success: true, meta: { changes: result.changes } }
      },
    }
  }
  return {
    prepare: (sql: string) => statementFor(sql),
    async batch(statements: Array<{ all(): Promise<unknown> }>) {
      const results = []
      for (const statement of statements) results.push(await statement.all())
      return results
    },
    async exec(sql: string) {
      sqlite.exec(sql)
      return { count: 0, duration: 0 }
    },
  } as unknown as D1Database
}

type Account = { id: string; session: string }

function addAccount(db: D1Database, id: string): Account {
  const sqlite = db
  const session = randomBytes(16).toString('hex')
  const now = new Date().toISOString()
  const later = new Date(Date.now() + 86_400_000).toISOString()
  void sqlite
    .prepare(`INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt, tier) VALUES (?, ?, ?, 0, ?, ?, 'free')`)
    .bind(id, id, `${id}@example.com`, now, now)
    .run()
  void sqlite
    .prepare(`INSERT INTO session (id, token, userId, expiresAt, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(`s-${id}`, session, id, later, now, now)
    .run()
  return { id, session }
}

function hostEnv(db: D1Database, plans: HostEnv['PLANS'] = missingPlans()): HostEnv {
  return { DB: db, PLANS: plans, BETTER_AUTH_SECRET: 'local-dev-secret-at-least-32-characters', PUBLIC_URL: ORIGIN }
}

function missingPlans(): HostEnv['PLANS'] {
  return { idFromName: () => 'id', get: () => ({ fetch: async () => new Response('missing', { status: 404 }) }) }
}

function call(env: HostEnv, path: string, init: RequestInit = {}): Promise<Response> {
  return handleHostRequest(new Request(`${ORIGIN}${path}`, init), env)
}

function pkce() {
  const verifier = randomBytes(32).toString('base64url')
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

async function register(env: HostEnv): Promise<string> {
  const response = await call(env, '/oauth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: [REDIRECT] }),
  })
  assert.equal(response.status, 201)
  return ((await response.json()) as { client_id: string }).client_id
}

function authorizePath(clientId: string, challenge: string): string {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'st',
    resource: `${ORIGIN}/mcp`,
  })
  return `/oauth/authorize?${params}`
}

/** Show the consent page to `account` and answer it. Returns the redirect back to the agent. */
async function consent(env: HostEnv, account: Account, clientId: string, challenge: string, decision = 'allow'): Promise<URL> {
  const shown = await call(env, authorizePath(clientId, challenge), { headers: { authorization: `Bearer ${account.session}` } })
  assert.equal(shown.status, 200)
  const html = await shown.text()
  assert.match(html, /Allow Claude to use your plans\?/)
  assert.match(html, new RegExp(`${account.id}@example\\.com`))
  const requestId = /name="request" value="([^"]+)"/.exec(html)?.[1] ?? ''
  const answered = await call(env, '/oauth/authorize', {
    method: 'POST',
    headers: { authorization: `Bearer ${account.session}`, origin: ORIGIN, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ request: requestId, decision }).toString(),
  })
  assert.equal(answered.status, 303)
  return new URL(answered.headers.get('location') ?? '')
}

async function exchange(env: HostEnv, clientId: string, code: string, verifier: string): Promise<Response> {
  return call(env, '/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: verifier, redirect_uri: REDIRECT }).toString(),
  })
}

async function signIn(env: HostEnv, account: Account): Promise<{ clientId: string; accessToken: string; refreshToken: string }> {
  const clientId = await register(env)
  const { verifier, challenge } = pkce()
  const back = await consent(env, account, clientId, challenge)
  assert.equal(back.searchParams.get('iss'), ORIGIN)
  const tokens = await exchange(env, clientId, back.searchParams.get('code') ?? '', verifier)
  assert.equal(tokens.status, 200)
  const body = (await tokens.json()) as { access_token: string; refresh_token: string }
  return { clientId, accessToken: body.access_token, refreshToken: body.refresh_token }
}

test('hosted MCP discovery, 401 challenge, and CORS', async () => {
  const env = hostEnv(d1())
  const challenge = await call(env, '/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
  assert.equal(challenge.status, 401)
  assert.match(challenge.headers.get('www-authenticate') ?? '', /resource_metadata="https:\/\/plan\.example\/\.well-known\/oauth-protected-resource\/mcp"/)
  assert.equal(challenge.headers.get('access-control-allow-origin'), '*')
  const resource = (await (await call(env, '/.well-known/oauth-protected-resource/mcp')).json()) as { resource: string; authorization_servers: string[] }
  assert.deepEqual(resource.authorization_servers, [ORIGIN])
  assert.equal(resource.resource, `${ORIGIN}/mcp`)
  const server = (await (await call(env, '/.well-known/oauth-authorization-server')).json()) as { issuer: string; registration_endpoint: string }
  assert.equal(server.issuer, ORIGIN)
  assert.equal(server.registration_endpoint, `${ORIGIN}/oauth/register`)
  const preflight = await call(env, '/mcp', { method: 'OPTIONS' })
  assert.equal(preflight.status, 204)
  assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /authorization/)
  // The consent page is a page, not an API: no CORS.
  const page = await call(env, '/oauth/authorize?client_id=nobody')
  assert.equal(page.headers.get('access-control-allow-origin'), null)
})

test('the consent page asks a signed-out person to sign in first', async () => {
  const env = hostEnv(d1())
  const clientId = await register(env)
  const response = await call(env, authorizePath(clientId, pkce().challenge))
  assert.equal(response.status, 302)
  const location = new URL(response.headers.get('location') ?? '', ORIGIN)
  assert.equal(location.pathname, '/login')
  assert.match(location.searchParams.get('next') ?? '', /^\/oauth\/authorize\?response_type=code&client_id=lpc_/)
})

test('a hosted token belongs to the account that allowed it', async () => {
  const db = d1()
  const env = hostEnv(db)
  const alice = addAccount(db, 'alice')
  const { clientId, accessToken, refreshToken } = await signIn(env, alice)
  const store = hostedOAuthStore(db)
  assert.equal((await store.verifyAccessToken(accessToken, Date.now()))?.subject, 'alice')

  // Refresh rotates and keeps the account.
  const refreshed = await call(env, '/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken }).toString(),
  })
  assert.equal(refreshed.status, 200)
  const next = (await refreshed.json()) as { access_token: string }
  assert.equal((await store.verifyAccessToken(next.access_token, Date.now()))?.subject, 'alice')
  const reused = await call(env, '/oauth/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', client_id: clientId, refresh_token: refreshToken }).toString(),
  })
  assert.equal(reused.status, 400)

  // The account lists its agent and can sign it out.
  const listed = (await (await call(env, '/api/account/agents', { headers: { authorization: `Bearer ${alice.session}` } })).json()) as {
    url: string
    agents: Array<{ clientId: string; clientName: string }>
  }
  assert.equal(listed.url, `${ORIGIN}/mcp`)
  assert.deepEqual(listed.agents.map((agent) => agent.clientName), ['Claude'])
  const revoked = await call(env, `/api/account/agents/${clientId}`, { method: 'DELETE', headers: { authorization: `Bearer ${alice.session}` } })
  assert.deepEqual(await revoked.json(), { ok: true, revoked: 1 })
  assert.equal(await store.verifyAccessToken(next.access_token, Date.now()), null)
})

test('a consent page answers only for the account it was shown to, and only from its own origin', async () => {
  const db = d1()
  const env = hostEnv(db)
  const alice = addAccount(db, 'alice')
  const mallory = addAccount(db, 'mallory')
  const clientId = await register(env)
  const shown = await call(env, authorizePath(clientId, pkce().challenge), { headers: { authorization: `Bearer ${alice.session}` } })
  const requestId = /name="request" value="([^"]+)"/.exec(await shown.text())?.[1] ?? ''
  const answer = (account: Account, origin: string) =>
    call(env, '/oauth/authorize', {
      method: 'POST',
      headers: { authorization: `Bearer ${account.session}`, origin, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ request: requestId, decision: 'allow' }).toString(),
    })
  assert.equal((await answer(alice, 'https://evil.example')).status, 403)
  assert.equal((await answer(mallory, ORIGIN)).status, 403)
  // The page was used up by the refused answer above; it does not work a second time.
  assert.equal((await answer(alice, ORIGIN)).status, 400)

  // Deny goes back to the agent with access_denied.
  const { challenge } = pkce()
  const denied = await consent(env, alice, clientId, challenge, 'deny')
  assert.equal(denied.searchParams.get('error'), 'access_denied')

  // A code works once, and only with its verifier.
  const fresh = pkce()
  const back = await consent(env, alice, clientId, fresh.challenge)
  const code = back.searchParams.get('code') ?? ''
  assert.equal((await exchange(env, clientId, code, pkce().verifier)).status, 400)
  assert.equal((await exchange(env, clientId, code, fresh.verifier)).status, 400)
})

/** Calls the Worker in-process: the SDK client's fetch goes straight to handleHostRequest. */
async function mcpClient(env: HostEnv, accessToken: string): Promise<Client> {
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers)
        headers.set('authorization', `Bearer ${accessToken}`)
        return handleHostRequest(new Request(input, { ...init, headers }), env)
      },
    }),
  )
  return client
}

function toolText(result: unknown): string {
  return (result as { content: Array<{ text: string }> }).content[0]?.text ?? ''
}

test('hosted tools refuse a broken plan and a plan on another account', async () => {
  const db = d1()
  const env = hostEnv(db)
  const alice = addAccount(db, 'alice')
  await db
    .prepare(`INSERT INTO plans (id, user_id, token, title, mode, status, started_at, heartbeat_at, meta) VALUES (?, 'bob', 'secret', 'Bob plan', 'watch', 'running', 0, 0, '{}')`)
    .bind('bobs-plan-0001')
    .run()
  const { accessToken } = await signIn(env, alice)
  const client = await mcpClient(env, accessToken)
  try {
    const listed = (await client.listTools()).tools
    const setMode = listed.find((tool) => tool.name === 'set_mode')?.inputSchema.properties as Record<string, { enum?: string[] }>
    assert.deepEqual(Object.keys(setMode).sort(), ['mode', 'plan'])
    assert.deepEqual(setMode.mode?.enum, ['review', 'watch'])
    const tools = listed.map((tool) => tool.name)
    assert.deepEqual(tools, ['plan_format', 'list_projects', 'list_plans', 'serve_plan', 'wait_for_events', 'set_mode', 'reply_to_comment', 'update_run', 'close_plan'])
    const format = toolText(await client.callTool({ name: 'plan_format', arguments: {} }))
    assert.match(format, /^# Writing a Living Plan/)
    assert.match(format, /<workflow id="rollout"/)
    // Refused before anything is published: no plan row, and no plan object is called.
    const missing = await client.callTool({ name: 'serve_plan', arguments: { source: '# No workflow\n\nJust text.\n' } })
    assert.equal(missing.isError, true)
    assert.match(toolText(missing), /was not served.*requires a workflow block/)
    const rows = await db.prepare(`SELECT COUNT(*) AS n FROM plans WHERE user_id = 'alice'`).first<{ n: number }>()
    assert.equal(rows?.n, 0)
    for (const name of ['set_mode', 'close_plan', 'wait_for_events', 'update_run']) {
      const refused = await client.callTool({ name, arguments: { plan: 'bobs-plan-0001', ...(name === 'set_mode' ? { mode: 'watch' } : {}), ...(name === 'update_run' ? { action: 'start' } : {}) } })
      assert.equal(refused.isError, true, name)
      assert.match(toolText(refused), /No plan with that id on this account/)
    }
  } finally {
    await client.close()
  }
})

test('serve_plan saves the project, and asks for one when the plan names none', async () => {
  const db = d1()
  let mode = 'watch'
  const plans: HostEnv['PLANS'] = {
    idFromName: () => 'id',
    get: () => ({
      fetch: async (request: Request) => {
        if (new URL(request.url).pathname === '/api/mode') mode = ((await request.json()) as { mode: string }).mode
        return Response.json({ revision: 1, pending: [], mode })
      },
    }),
  }
  const env = hostEnv(db, plans)
  const alice = addAccount(db, 'alice')
  const add = (id: string, user: string, meta: unknown) =>
    db
      .prepare(`INSERT INTO plans (id, user_id, token, title, mode, status, started_at, heartbeat_at, meta) VALUES (?, ?, 'secret', 'Plan', 'watch', 'running', 0, 0, ?)`)
      .bind(id, user, JSON.stringify(meta))
      .run()
  await add('trail-plan-01', 'alice', { project: 'trail', projectChoice: 'Trail guide' })
  await add('gone-plan-001', 'alice', { project: 'Old shed', deletedAt: 1 })
  await add('bobs-plan-001', 'bob', { project: 'Secret club' })
  const source = (project?: string) =>
    `---\ntitle: Seeds\n${project ? `project: ${project}\n` : ''}---\n# Seeds\n\n<phase id="one" title="One" status="active">\nWork.\n</phase>\n\n<workflow id="path" title="Path">\n\`\`\`workflow\none | One | one\n\`\`\`\n</workflow>\n`
  const client = await mcpClient(env, (await signIn(env, alice)).accessToken)
  type Served = { id: string; project_hint?: string; projects?: string[] }
  const serve = async (args: Record<string, unknown>) => {
    const result = await client.callTool({ name: 'serve_plan', arguments: args })
    assert.notEqual(result.isError, true, toolText(result))
    return JSON.parse(toolText(result)) as Served
  }
  try {
    // Both ways to read the names leave out deleted plans and other accounts.
    const listed = JSON.parse(toolText(await client.callTool({ name: 'list_projects', arguments: {} })))
    assert.deepEqual(listed, { projects: [{ name: 'Trail guide', plans: 1, last_used: '1970-01-01T00:00:00.000Z' }], plans_without_project: 0 })
    // A project without plans is listed too, with no last use.
    await db.prepare(`INSERT INTO user_settings (user_id, meta) VALUES ('alice', '{"projectsCreated":{"winter market":"Winter market"}}')`).bind().run()
    const more = JSON.parse(toolText(await client.callTool({ name: 'list_projects', arguments: {} }))) as { projects: unknown[] }
    assert.deepEqual(more.projects.at(-1), { name: 'Winter market', plans: 0, last_used: null })
    await db.prepare(`DELETE FROM user_settings WHERE user_id = 'alice'`).bind().run()
    const format = (await client.callTool({ name: 'plan_format', arguments: {} })) as { content: Array<{ text: string }> }
    assert.match(format.content[1]?.text ?? '', /\["Trail guide"\]/)
    const named = await serve({ source: source('Community garden') })
    assert.match(named.project_hint ?? '', /“Community garden” is a new project/)
    assert.deepEqual(named.projects, ['Trail guide'])
    // Said once.
    assert.equal((await serve({ plan: named.id, source: source('Community garden') })).project_hint, undefined)
    const unnamed = await serve({ source: source() })
    assert.match(unnamed.project_hint ?? '', /names no project.*`project: <name>`/)
    assert.deepEqual(unnamed.projects, ['Community garden', 'Trail guide'])
    // The person already chose where this one goes.
    assert.equal((await serve({ plan: 'trail-plan-01', source: source() })).project_hint, undefined)
    // The list shows a review the agent asked for.
    await client.callTool({ name: 'set_mode', arguments: { plan: named.id, mode: 'review' } })
    assert.equal((await db.prepare('SELECT mode FROM plans WHERE id = ?').bind(named.id).first<{ mode: string }>())?.mode, 'review')
    const row = await db.prepare('SELECT meta FROM plans WHERE id = ?').bind(named.id).first<{ meta: string }>()
    assert.equal((JSON.parse(row?.meta ?? '{}') as { project?: string }).project, 'Community garden')
  } finally {
    await client.close()
  }
})

test('list_plans gives the plans of a day with their steps, as the dashboard shows them', async () => {
  const db = d1()
  const env = hostEnv(db)
  const alice = addAccount(db, 'alice')
  const client = await mcpClient(env, (await signIn(env, alice)).accessToken)
  type Listed = {
    projects: unknown[]
    plans: Array<{ id: string; project: string | null; url: string; open: boolean; last_used: string; steps_done: number; steps_total: number; open_questions: number; lead: string | null; step: string | null; steps: Array<{ label: string; status: string; asks: boolean }> | null }>
    left_out: number
  }
  const list = async (args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name: 'list_plans', arguments: args })
    assert.notEqual(result.isError, true, toolText(result))
    return JSON.parse(toolText(result)) as Listed
  }
  const ids = (listed: Listed) => listed.plans.map((plan) => plan.id)
  const now = Date.now()
  const hours = (count: number) => now - count * 3_600_000
  const node = (id: string, status: string, asks = false) => ({ id, label: `Step ${id}`, status, ...(asks ? { asks } : {}) })
  const add = (id: string, usedAt: number, meta: unknown, { user = 'alice', endedAt = null as number | null } = {}) =>
    db
      .prepare(`INSERT INTO plans (id, user_id, token, title, mode, status, started_at, heartbeat_at, ended_at, meta) VALUES (?, ?, 'secret-token', ?, 'watch', ?, ?, ?, ?, ?)`)
      .bind(id, user, `Title ${id}`, endedAt === null ? 'running' : 'executed', hours(900), usedAt, endedAt, JSON.stringify(meta))
      .run()
  try {
    const tool = (await client.listTools()).tools.find((each) => each.name === 'list_plans')
    assert.equal(tool?.annotations?.readOnlyHint, true)
    assert.equal(tool?.annotations?.openWorldHint, false)
    assert.deepEqual(await list(), { projects: [], plans: [], left_out: 0 })

    // The steps are saved out of order: the links give the order of the line.
    const chain = (...nodes: ReturnType<typeof node>[]) => ({ nodes: [...nodes].reverse(), links: nodes.slice(1).map((each, index) => ({ from: nodes[index]!.id, to: each.id })) })
    await add('today-plan-01', hours(1), { project: 'Garden', completionState: 'idle', steps: chain(node('a', 'done'), node('b', 'pending')) })
    await add('asking-plan-1', hours(100), { project: 'garden', completionState: 'idle', interactionTotal: 1, steps: chain(node('a', 'done'), node('b', 'pending', true), node('c', 'pending')) })
    await add('active-plan-1', hours(90), { completionState: 'idle', steps: chain(node('a', 'active')) })
    await add('quiet-plan-01', hours(80), { completionState: 'idle', steps: chain(node('a', 'pending')) })
    await add('unsaved-plan1', hours(2), { project: 'Shed', completionState: 'idle', phaseTotal: 4, phaseDone: 3 })
    await add('done-plan-001', hours(3), { completionState: 'idle', steps: chain(node('a', 'done')) }, { endedAt: hours(3) })
    await add('old-plan-0001', hours(800), { completionState: 'idle', steps: chain(node('a', 'done')) }, { endedAt: hours(800) })
    await add('gone-plan-001', hours(1), { project: 'Garden', deletedAt: 1, steps: chain(node('a', 'active')) })
    await add('bobs-plan-001', hours(1), { project: 'Garden', steps: chain(node('a', 'active')) }, { user: 'bob' })
    await db.prepare(`INSERT INTO user_settings (user_id, meta) VALUES ('alice', '{"projectLooks":{"garden":{"color":"green","icon":"sprout"}}}')`).bind().run()
    const before = await db.prepare('SELECT id, meta, heartbeat_at FROM plans ORDER BY id').all()

    const since = new Date(hours(24)).toISOString()
    const today = await list({ since })
    // Read-only: no plan row changed.
    assert.deepEqual(await db.prepare('SELECT id, meta, heartbeat_at FROM plans ORDER BY id').all(), before)
    assert.deepEqual(ids(today), ['asking-plan-1', 'today-plan-01', 'unsaved-plan1', 'done-plan-001', 'active-plan-1'])
    assert.deepEqual(today.plans[0], {
      id: 'asking-plan-1',
      title: 'Title asking-plan-1',
      // Spelled as the project's last used plan spells it.
      project: 'Garden',
      url: `${ORIGIN}/plans/asking-plan-1/`,
      open: true,
      last_used: new Date(hours(100)).toISOString(),
      steps_done: 1,
      steps_total: 3,
      open_questions: 1,
      lead: 'Waiting for you',
      step: 'Step b',
      steps: [
        { label: 'Step a', status: 'done', asks: false },
        { label: 'Step b', status: 'pending', asks: true },
        { label: 'Step c', status: 'pending', asks: false },
      ],
    })
    assert.deepEqual(today.projects, [{ name: 'Garden', color: 'green', icon: 'sprout' }, { name: 'Shed', color: 'gray', icon: 'folder' }])
    const unsaved = today.plans[2]!
    assert.deepEqual([unsaved.steps, unsaved.lead, unsaved.step, unsaved.steps_done, unsaved.steps_total], [null, null, null, 3, 4])
    const done = today.plans[3]!
    assert.deepEqual([done.open, done.lead, done.step], [false, 'All steps are done', null])

    // The same plans as the dashboard's filter Today, and beside them the open ones that are at work or wait.
    const response = await call(env, '/api/account/changes', { headers: { authorization: `Bearer ${alice.session}` } })
    const copy = (await response.json()) as { plans: ProgressPlan[] }
    const used = copy.plans.filter((plan) => usedSince(plan, hours(24), Date.now())).map((plan) => plan.id)
    assert.deepEqual(ids(today).filter((id) => id !== 'asking-plan-1' && id !== 'active-plan-1').sort(), used.sort())

    // Another time zone for the same moment, a project, and a limit.
    assert.deepEqual(ids(await list({ since: since.replace('Z', '+00:00') })), ids(today))
    assert.deepEqual(ids(await list({ since, project: 'GARDEN' })), ['asking-plan-1', 'today-plan-01'])
    assert.deepEqual(ids(await list({ project: 'Nothing here' })), [])
    const two = await list({ since, limit: 2 })
    assert.deepEqual([ids(two), two.left_out], [['asking-plan-1', 'today-plan-01'], 3])
    // Without since: open plans and the ones that finished in the last 30 days.
    const all = await list()
    assert.equal(all.left_out, 0)
    assert.ok(ids(all).includes('quiet-plan-01') && !ids(all).includes('old-plan-0001'))
    assert.ok(ids(await list({ since: new Date(hours(850)).toISOString() })).includes('old-plan-0001'))
    assert.doesNotMatch(JSON.stringify(all), /secret-token|gone-plan|bobs-plan/)

    for (const bad of ['yesterday', '2027-13-45T00:00:00Z', '2027-01-01T00:00:00']) {
      const refused = await client.callTool({ name: 'list_plans', arguments: { since: bad } })
      assert.equal(refused.isError, true, bad)
      assert.match(toolText(refused), /since must be an ISO time/)
    }
    assert.equal((await client.callTool({ name: 'list_plans', arguments: { limit: 101 } })).isError, true)
  } finally {
    await client.close()
  }
})

test('serve_plan tells a closed plan from one that changed on the page', async () => {
  const db = d1()
  let refused: () => Response = () => new Response()
  const plans: HostEnv['PLANS'] = {
    idFromName: () => 'id',
    get: () => ({ fetch: async (request: Request) => (request.method === 'PUT' ? refused() : Response.json({ revision: 1, pending: [], mode: 'watch' })) }),
  }
  const env = hostEnv(db, plans)
  const alice = addAccount(db, 'alice')
  await db
    .prepare(`INSERT INTO plans (id, user_id, token, title, mode, status, started_at, heartbeat_at, meta) VALUES ('shed-plan-0001', 'alice', 'secret', 'Shed', 'watch', 'running', 0, 0, '{}')`)
    .run()
  const source = '---\ntitle: Shed\nproject: Garden\n---\n# Shed\n\n<phase id="one" title="One" status="active">\nWork.\n</phase>\n\n<workflow id="path" title="Path">\n```workflow\none | One | one\n```\n</workflow>\n'
  const client = await mcpClient(env, (await signIn(env, alice)).accessToken)
  try {
    refused = () => new Response('This plan is closed.', { status: 409, headers: { 'content-type': 'text/plain; charset=utf-8' } })
    const closed = await client.callTool({ name: 'serve_plan', arguments: { plan: 'shed-plan-0001', source } })
    assert.equal(closed.isError, true)
    assert.equal(toolText(closed), 'This plan is closed.')
    refused = () => Response.json({ revision: 2 }, { status: 409 })
    const stale = await client.callTool({ name: 'serve_plan', arguments: { plan: 'shed-plan-0001', source } })
    assert.match(toolText(stale), /The plan changed on the page while you published/)
  } finally {
    await client.close()
  }
})

test('update_run sends the diagram to the plan as its agent', async () => {
  const db = d1()
  const sent: Array<{ path: string; authorization: string | null; body: unknown }> = []
  let answer = () => Response.json({ ok: true, execution: { active: false, graph: { nodes: [{ id: 'dig', label: 'dig', status: 'active' }] } } })
  const plans: HostEnv['PLANS'] = {
    idFromName: () => 'id',
    get: () => ({
      fetch: async (request: Request) => {
        const path = new URL(request.url).pathname
        if (!path.startsWith('/api/execution/')) return new Response('missing', { status: 404 })
        sent.push({ path, authorization: request.headers.get('authorization'), body: await request.json() })
        return answer()
      },
    }),
  }
  const env = hostEnv(db, plans)
  const alice = addAccount(db, 'alice')
  await db
    .prepare(`INSERT INTO plans (id, user_id, token, title, mode, status, started_at, heartbeat_at, meta) VALUES ('shed-plan-0001', 'alice', 'secret', 'Shed', 'watch', 'running', 0, 0, '{}')`)
    .run()
  const client = await mcpClient(env, (await signIn(env, alice)).accessToken)
  const update = (args: Record<string, unknown>) => client.callTool({ name: 'update_run', arguments: { plan: 'shed-plan-0001', ...args } })
  try {
    const drawn = await update({ action: 'update', step: 'Digging', graph: { nodes: [{ id: 'dig', status: 'active', ref: 'one' }] } })
    assert.deepEqual(JSON.parse(toolText(drawn)), { ok: true, running: false, steps: [{ id: 'dig', status: 'active' }] })
    assert.deepEqual(sent, [
      {
        path: '/api/execution/push',
        authorization: 'Bearer secret',
        body: { step: 'Digging', graph: { nodes: [{ id: 'dig', label: 'dig', status: 'active', planRef: 'one' }] } },
      },
    ])
    answer = () => new Response('This plan is closed.', { status: 409 })
    const refused = await update({ action: 'stop' })
    assert.equal(refused.isError, true)
    assert.equal(toolText(refused), 'This plan is closed.')
  } finally {
    await client.close()
  }
})

/** A stand-in agent socket: frames are pushed by the test, and closing it is recorded. */
class FakeSocket {
  listeners = new Map<string, Array<(event: { data: unknown }) => void>>()
  closed = false
  accept() {}
  addEventListener(type: string, listener: (event: { data: unknown }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  emit(type: string, data?: unknown) {
    for (const listener of this.listeners.get(type) ?? []) listener({ data: typeof data === 'string' ? data : JSON.stringify(data) })
  }
  close() {
    this.closed = true
  }
}

test('wait_for_events reads the plan socket, batches, and acks only what it returns', async () => {
  const db = d1()
  await db
    .prepare(`INSERT INTO plans (id, user_id, token, title, mode, status, started_at, heartbeat_at, meta) VALUES (?, 'alice', 'plan-token', 'Plan', 'watch', 'running', 0, 0, '{}')`)
    .bind('alice-plan-0001')
    .run()
  const sockets: FakeSocket[] = []
  const acks: unknown[] = []
  const plans: HostEnv['PLANS'] = {
    idFromName: () => 'id',
    get: () => ({
      fetch: async (request: Request) => {
        const path = new URL(request.url).pathname
        assert.equal(request.headers.get('authorization'), 'Bearer plan-token')
        if (path === '/api/agent-events/ack') {
          acks.push(await request.json())
          return Response.json({ ok: true })
        }
        const socket = new FakeSocket()
        sockets.push(socket)
        const response = new Response(null, { status: 200 })
        Object.defineProperty(response, 'webSocket', { value: socket })
        return response
      },
    }),
  }
  const env = hostEnv(db, plans)
  const plan = { id: 'alice-plan-0001', token: 'plan-token', status: 'running' }
  const record = (id: string, seq: number) => ({ id, seq, event: 'comment', data: { id: `cmt_${seq}`, text: 'hi' }, createdAt: 1, deliveredAt: null })

  // A pending submission in hello comes back at once, with one sent right after it.
  const first = waitOnPlan(env, plan, 5_000, new AbortController().signal)
  await Bun.sleep(10)
  sockets[0]?.emit('message', { event: 'hello', data: { mode: 'comment', pending: [record('evt_1', 1)] } })
  sockets[0]?.emit('message', { event: 'notice', data: record('evt_2', 2) })
  const got = await first
  assert.deepEqual(got.events.map((event) => event.id), ['evt_1', 'evt_2'])
  assert.equal(got.mode, 'comment')
  assert.equal(sockets[0]?.closed, true)
  assert.deepEqual(acks, [{ ids: ['evt_1', 'evt_2'] }])

  // Nothing arrives: an empty list at the timeout, nothing acked.
  const quiet = await (async () => {
    const waiting = waitOnPlan(env, plan, 50, new AbortController().signal)
    await Bun.sleep(5)
    sockets[1]?.emit('message', { event: 'hello', data: { mode: 'watch', pending: [] } })
    return waiting
  })()
  assert.deepEqual(quiet.events, [])
  assert.equal(acks.length, 1)

  // A cancelled call leaves what arrived queued.
  const cancel = new AbortController()
  const cancelled = waitOnPlan(env, plan, 5_000, cancel.signal)
  await Bun.sleep(5)
  sockets[2]?.emit('message', { event: 'notice', data: record('evt_3', 3) })
  cancel.abort()
  assert.deepEqual((await cancelled).events, [])
  assert.equal(acks.length, 1)

  // The plan closing ends the wait.
  const closing = waitOnPlan(env, plan, 5_000, new AbortController().signal)
  await Bun.sleep(5)
  sockets[3]?.emit('close')
  assert.equal((await closing).closed, true)
})

test('a hosted wait_for_events is a task the agent polls: each poll looks at the plan once', async () => {
  const db = d1()
  const alice = addAccount(db, 'alice')
  const bob = addAccount(db, 'bob')
  await db
    .prepare(`INSERT INTO plans (id, user_id, token, title, mode, status, started_at, heartbeat_at, meta) VALUES (?, 'alice', 'plan-token', 'Plan', 'watch', 'running', 0, 0, '{}')`)
    .bind('alice-plan-0001')
    .run()
  let pending: unknown[] = []
  const acks: unknown[] = []
  let sockets = 0
  const plans: HostEnv['PLANS'] = {
    idFromName: () => 'id',
    get: () => ({
      fetch: async (request: Request) => {
        if (request.headers.get('upgrade')) sockets += 1
        const path = new URL(request.url).pathname
        if (path === '/api/events') {
          assert.equal(request.headers.get('x-living-plan-actor'), 'account')
          return Response.json({ pending })
        }
        if (path === '/view') return Response.json({ mode: 'comment', revision: 1 })
        if (path === '/api/agent-events/ack') {
          assert.equal(request.headers.get('authorization'), 'Bearer plan-token')
          const body = (await request.json()) as { ids: string[] }
          acks.push(body)
          pending = pending.filter((entry) => !body.ids.includes((entry as { id: string }).id))
          return Response.json({ ok: true })
        }
        return new Response('missing', { status: 404 })
      },
    }),
  }
  const env = hostEnv(db, plans)
  const fetcher = (request: Request) => handleHostRequest(request, env)
  const { accessToken } = await signIn(env, alice)
  const call = (method: string, params: Record<string, unknown>) => rpc(fetcher, `${ORIGIN}/mcp`, accessToken, method, params)
  const record = (id: string, seq: number) => ({ id, seq, event: 'comment', data: { id: `cmt_${seq}`, text: 'hi' }, createdAt: 1, deliveredAt: null })

  const discovered = await call('server/discover', {})
  assert.deepEqual(discovered.result?.capabilities?.extensions?.[TASKS_EXTENSION], {})

  const task = (await call('tools/call', { name: 'wait_for_events', arguments: { plan: 'alice-plan-0001', timeout_seconds: 60 } })).result
  assert.equal(task.resultType, 'task')
  assert.equal(task.status, 'working')
  assert.equal(sockets, 0, 'a task does not hold the plan socket open')
  const get = () => call('tasks/get', { taskId: task.taskId })
  assert.equal((await get()).result.status, 'working')
  assert.equal(acks.length, 0)

  // Another account cannot see it.
  const other = await signIn(env, bob)
  assert.equal((await rpc(fetcher, `${ORIGIN}/mcp`, other.accessToken, 'tasks/get', { taskId: task.taskId })).error?.code, -32602)

  // What arrives completes the task on the next poll, and is acked once.
  pending = [record('evt_2', 2), record('evt_1', 1)]
  const done = (await get()).result
  assert.equal(done.status, 'completed')
  const heard = resultJson(done.result)
  assert.deepEqual(heard.events.map((event: { id: string }) => event.id), ['evt_1', 'evt_2'])
  assert.equal(heard.mode, 'comment')
  assert.deepEqual(acks, [{ ids: ['evt_1', 'evt_2'] }])
  assert.deepEqual(resultJson((await get()).result.result), heard)
  assert.equal(acks.length, 1)

  // No one answers: the deadline completes it with an empty list, and nothing is acked.
  const quiet = (await call('tools/call', { name: 'wait_for_events', arguments: { plan: 'alice-plan-0001', timeout_seconds: 1 } })).result
  const timedOut = await settleTask(() => call('tasks/get', { taskId: quiet.taskId }), 3_000)
  assert.deepEqual(resultJson(timedOut.result), { events: [], mode: 'comment', timedOut: true })
  assert.equal(acks.length, 1)

  // A cancelled task stays cancelled and takes nothing.
  const cancelled = (await call('tools/call', { name: 'wait_for_events', arguments: { plan: 'alice-plan-0001', timeout_seconds: 60 } })).result
  assert.equal((await call('tasks/cancel', { taskId: cancelled.taskId })).error, undefined)
  pending = [record('evt_3', 3)]
  assert.equal((await call('tasks/get', { taskId: cancelled.taskId })).result.status, 'cancelled')
  assert.equal(acks.length, 1)

  // A closed plan ends the wait with the error a blocking call gets.
  const closing = (await call('tools/call', { name: 'wait_for_events', arguments: { plan: 'alice-plan-0001', timeout_seconds: 60 } })).result
  await db.prepare(`UPDATE plans SET status = 'executed' WHERE id = 'alice-plan-0001'`).run()
  const closed = (await call('tasks/get', { taskId: closing.taskId })).result
  assert.equal(closed.result.isError, true)
  assert.match(closed.result.content[0].text, /closed while waiting/)
})
