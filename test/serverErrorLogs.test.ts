import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { readFileSync } from 'node:fs'
import { Client, InMemoryTransport as ClientTransport } from '@modelcontextprotocol/client'
import { createHostApp, hostedPlanPage, hostedPlanVersionPage, type HostEnv } from '../src/host/app.ts'
import { authLog } from '../src/host/auth.ts'
import { createHostedPlanTools } from '../src/host/mcpTools.ts'
import { MCP_WAIT_TASKS_SQL, hostedTaskBackend, startHostedWait } from '../src/host/mcpWaitTasks.ts'
import { MAX_RUNNING_TASKS } from '../src/mcp/waitTasks.ts'
import { PlanRoomError } from '../src/host/planRoom.ts'
import { ExpectedError, loggableError, reportError } from '../src/host/reportError.ts'

const BASE = 'https://plan.example'
const PLAN = 'plan-log-0001'
const SECRET = 'words from a private plan'

let logged: unknown[][] = []
const original = { error: console.error, warn: console.warn }

beforeEach(() => {
  logged = []
  console.error = (...args: unknown[]) => void logged.push(args)
  console.warn = () => undefined
})
afterEach(() => {
  Object.assign(console, original)
})

/** The one error-level log, checked for a stack and for no private text. */
function onlyLog(where: string): Error {
  assert.equal(logged.length, 1, JSON.stringify(logged.map((args) => String(args[1]))))
  const [phrase, error] = logged[0] ?? []
  assert.equal(phrase, where)
  assert.ok(error instanceof Error)
  assert.match(error.stack ?? '', /\n\s+at .+:\d+:\d+/)
  assert.ok(!`${error.message}${error.stack}`.includes(SECRET))
  return error
}

function authAs(userId: string | null) {
  const session = userId ? { user: { id: userId, email: `${userId}@example.com` }, session: { token: 't' } } : null
  return () => ({ api: { getSession: async () => session } }) as never
}

function brokenDb(message = 'D1_ERROR: no such table: plans: SQLITE_ERROR'): D1Database {
  const fail = () => {
    throw new Error(message)
  }
  // `batch` and `exec` are how Better Auth knows a D1 database.
  return { prepare: fail, batch: fail, exec: fail } as unknown as D1Database
}

/** D1 over bun:sqlite, with the queries `fail` picks failing. */
function d1Over(sqlite: Database, fail: (sql: string) => Error | undefined = () => undefined): D1Database {
  const statementFor = (sql: string, values: unknown[] = []) => {
    const run = <T>(read: () => T): T => {
      const failure = fail(sql)
      if (failure) throw failure
      return read()
    }
    return {
      bind: (...next: unknown[]) => statementFor(sql, next),
      first: async () => run(() => sqlite.prepare(sql).get(...(values as never[])) ?? null),
      all: async () => run(() => ({ results: sqlite.prepare(sql).all(...(values as never[])), meta: { changes: 0 } })),
      run: async () => run(() => ({ meta: { changes: sqlite.prepare(sql).run(...(values as never[])).changes } })),
    }
  }
  return {
    prepare: (sql: string) => statementFor(sql),
    batch: async (statements: Array<{ all(): Promise<unknown> }>) => Promise.all(statements.map((statement) => statement.all())),
    exec: async (sql: string) => {
      sqlite.exec(sql)
      return { count: 0, duration: 0 }
    },
  } as unknown as D1Database
}

function envWith(db: D1Database): HostEnv {
  return {
    DB: db,
    PLANS: { idFromName: () => 'id', get: () => ({ fetch: async () => new Response('missing', { status: 404 }) }) },
    BETTER_AUTH_SECRET: 'local-dev-secret-at-least-32-characters',
  }
}

test('an unexpected host error is logged once and answers as before', async () => {
  const app = createHostApp(envWith(brokenDb()), { auth: authAs('owner') })
  const response = await app.fetch(new Request(`${BASE}/plans/${PLAN}`))
  assert.equal(response.status, 500)
  assert.equal(await response.text(), 'D1_ERROR: no such table: plans: SQLITE_ERROR')
  assert.equal(onlyLog('Host request failed').message, 'D1_ERROR: no such table: plans: SQLITE_ERROR')
})

test('a host error that quotes a plan is logged without its message', async () => {
  const app = createHostApp(envWith(brokenDb(`Unexpected token in "${SECRET}"\n    at ${SECRET}`)), { auth: authAs('owner') })
  const response = await app.fetch(new Request(`${BASE}/plans/${PLAN}`))
  assert.equal(response.status, 500)
  assert.match(await response.text(), new RegExp(SECRET))
  assert.equal(onlyLog('Host request failed').message, '(message withheld)')
})

test('routes that answer their own 500 log the cause', async () => {
  const app = createHostApp(envWith(brokenDb()), { auth: authAs('owner') })
  for (const [path, where, body] of [
    ['/api/account/push', 'Notifications read failed', 'Could not read notifications.'],
    ['/api/account/dashboard', 'Dashboard read failed', 'Could not read the dashboard.'],
    ['/api/account/usage', 'Storage usage read failed', 'Could not read storage usage.'],
  ] as const) {
    logged = []
    const response = await app.fetch(new Request(`${BASE}${path}`))
    assert.equal(response.status, 500)
    assert.equal(await response.text(), body)
    onlyLog(where)
  }
})

test('expected host answers are not logged', async () => {
  const signedOut = createHostApp(envWith(brokenDb()), { auth: authAs(null) })
  assert.equal((await signedOut.fetch(new Request(`${BASE}/missing`))).status, 404)
  assert.equal((await signedOut.fetch(new Request(`${BASE}/api/account`))).status, 401)
  // Elysia fails on a body that is not JSON before the route runs.
  const invalid = await signedOut.fetch(
    new Request(`${BASE}/api/plans`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: `{"${SECRET}` }),
  )
  assert.equal(invalid.status, 500)
  assert.deepEqual(logged, [])
})

test('a failed session read is logged once, with its cause', async () => {
  const sqlite = new Database(':memory:')
  for (const name of ['0001_auth.sql', '0002_user_settings.sql', '0003_plan_versions.sql', '0004_one_schema.sql', '0005_plan_changes.sql']) {
    sqlite.exec(readFileSync(new URL(`../src/migrations/${name}`, import.meta.url), 'utf8'))
  }
  const message = 'D1_ERROR: storage is unavailable: SQLITE_IOERR'
  const db = d1Over(sqlite, (sql) => (/from "session"/i.test(sql) ? new Error(message) : undefined))
  const response = await createHostApp(envWith(db)).fetch(new Request(`${BASE}/api/account`, { headers: { cookie: await signedCookie() } }))
  assert.equal(response.status, 500)
  assert.equal(await response.text(), 'Failed to get session')
  assert.equal(onlyLog('Better Auth failed').message, message)
})

/** A cookie Better Auth accepts as signed, so it goes on to read the session from the database. */
async function signedCookie(): Promise<string> {
  const token = 'session-token'
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode('local-dev-secret-at-least-32-characters'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(token))
  const value = encodeURIComponent(`${token}.${Buffer.from(signature).toString('base64')}`)
  return `better-auth.session_token=${value}; __Secure-better-auth.session_token=${value}`
}

test('a plan page that cannot load logs the cause and still throws', async () => {
  // The session reads fine, so the page's own load fails and not Better Auth.
  const message = 'D1_ERROR: no such table: plans: SQLITE_ERROR'
  const { plan } = twoAccounts((sql) => (/from plans/i.test(sql) ? new Error(message) : undefined))
  await assert.rejects(plan('owner'))
  assert.equal(onlyLog('Plan page load failed').message, message)
})

/** Two accounts, a plan with one saved version on the first, and the session of either as a bearer. */
function twoAccounts(fail?: (sql: string) => Error | undefined) {
  const sqlite = new Database(':memory:')
  for (const name of ['0001_auth.sql', '0002_user_settings.sql', '0003_plan_versions.sql', '0004_one_schema.sql', '0005_plan_changes.sql']) {
    sqlite.exec(readFileSync(new URL(`../src/migrations/${name}`, import.meta.url), 'utf8'))
  }
  for (const id of ['owner', 'visitor']) {
    sqlite.exec(`INSERT INTO user (id, name, email, createdAt, updatedAt) VALUES ('${id}', '${id}', '${id}@example.com', '', '');
      INSERT INTO session (id, expiresAt, token, createdAt, updatedAt, userId) VALUES ('${id}', '2999-01-01T00:00:00.000Z', '${id}-session', '', '', '${id}')`)
  }
  sqlite.exec(`INSERT INTO plans (id, user_id, title, mode, status, started_at, heartbeat_at) VALUES ('${PLAN}', 'owner', '${SECRET}', 'watch', 'running', 1, 1);
    INSERT INTO plan_versions (id, plan_id, seq, title, body, created_at) VALUES ('v1', '${PLAN}', 1, '${SECRET}', '${SECRET}', 1)`)
  const env = envWith(d1Over(sqlite, fail))
  const request = (who: string | null) => new Request(`${BASE}/plans/${PLAN}`, { headers: who ? { authorization: `Bearer ${who}-session` } : {} })
  return {
    plan: (who: string | null, id = PLAN) => hostedPlanPage(request(who), env, id),
    version: (who: string | null, seq = '1', id = PLAN) => hostedPlanVersionPage(request(who), env, id, seq),
  }
}

test('a plan page that is refused says why, shows nothing of the plan, and is not logged', async () => {
  const { plan, version } = twoAccounts()
  const answers: Array<[Response, number]> = [
    [await plan(null), 401],
    [await version(null), 401],
    [await plan('visitor'), 403],
    [await version('visitor'), 403],
    [await version('visitor', '9'), 403],
    [await plan('visitor', 'plan-none-0001'), 404],
    [await version('visitor', '1', 'plan-none-0001'), 404],
    // The plan is listed, and its storage answers 404.
    [await plan('owner'), 404],
    [await version('owner', '9'), 404],
    [await version('owner', 'abc'), 404],
    [await version('owner'), 200],
  ]
  for (const [index, [response, status]] of answers.entries()) {
    assert.equal(response.status, status, `answer ${index}`)
    assert.equal((await response.text()).includes(SECRET), status === 200)
  }
  assert.deepEqual(logged, [])
})

test('a saved version that cannot be read is a failure, not a missing version', async () => {
  const { version } = twoAccounts((sql) => (sql.includes('body, created_at FROM plan_versions') ? new Error('D1_ERROR: storage is unavailable: SQLITE_IOERR') : undefined))
  await assert.rejects(version('owner'))
  onlyLog('Plan version page load failed')
})

test('Better Auth refusals are not logged as errors, and its faults are', () => {
  authLog('error', 'Invalid origin: https://other.example')
  authLog('warn', 'User not found')
  assert.deepEqual(logged, [])
  authLog('error', 'Failed to create user', new Error(SECRET))
  onlyLog('Better Auth failed')
})

type SqlRow = Record<string, unknown>

/** PlanObject outside workerd: the base class only keeps its arguments, and storage is bun:sqlite. */
async function planObject(options: { fail?: (query: string) => Error | undefined } = {}) {
  mock.module('cloudflare:workers', () => ({
    DurableObject: class {
      constructor(
        readonly ctx: unknown,
        readonly env: unknown,
      ) {}
    },
  }))
  const scope = globalThis as { WebSocketRequestResponsePair?: unknown }
  scope.WebSocketRequestResponsePair ??= class {}
  const { PlanObject } = await import('../src/host/planObject.ts')
  const sqlite = new Database(':memory:')
  const exec = (query: string, ...bindings: unknown[]) => {
    const failure = options.fail?.(query)
    if (failure) throw failure
    const rows = sqlite.prepare(query).all(...(bindings as never[])) as SqlRow[]
    return { toArray: () => rows }
  }
  const ctx = {
    storage: { sql: { exec }, setAlarm: async () => undefined },
    setWebSocketAutoResponse: () => undefined,
    getWebSockets: () => [],
    getTags: () => [],
    waitUntil: () => undefined,
  }
  const object = new PlanObject(ctx as never, {})
  const init = await object.fetch(
    new Request('https://plan.internal/internal/init', {
      method: 'POST',
      headers: { 'x-living-plan-id': PLAN },
      body: JSON.stringify({ token: 'plan-token', title: 'Plan', mode: 'watch', tier: 'free', source: '# Plan\n' }),
    }),
  )
  assert.equal(init.status, 200)
  return (method: string, path: string, body?: string, headers: Record<string, string> = {}) =>
    object.fetch(
      new Request(`https://plan.internal${path}`, {
        method,
        headers: { ...headers, authorization: 'Bearer plan-token', 'x-living-plan-actor': method === 'GET' ? 'account' : '' },
        ...(body === undefined ? {} : { body }),
      }),
    )
}

test('an unexpected plan object error is logged once and answers as before', async () => {
  let failing = false
  const call = await planObject({ fail: (query) => (failing && query.includes('FROM events WHERE delivered_at') ? new Error(SECRET) : undefined) })
  assert.equal((await call('GET', '/api/events')).status, 200)
  failing = true
  const response = await call('GET', '/api/events')
  assert.equal(response.status, 500)
  assert.equal(await response.text(), SECRET)
  onlyLog('Plan object request failed')
})

test('expected plan object answers are not logged', async () => {
  const call = await planObject()
  const json = { 'content-type': 'application/json' }
  assert.equal((await call('GET', '/api/nothing')).status, 404)
  assert.equal((await call('PUT', '/source', JSON.stringify({ markdown: '# Late', revision: 99 }))).status, 409)
  assert.equal((await call('POST', '/api/mode', JSON.stringify({ mode: 'other' }))).status, 400)
  // A body that is not JSON still answers 500 with the parser's message, and it is not our fault.
  const invalid = await call('PUT', '/theme', `{"${SECRET}`)
  assert.equal(invalid.status, 500)
  assert.notEqual(await invalid.text(), '')
  assert.equal((await call('PUT', '/source', `{"${SECRET}`, json)).status, 500)
  assert.deepEqual(logged, [])
})

test('PlanRoomError is logged only from 500 up', () => {
  reportError('Plan object request failed', new PlanRoomError(409, 'This plan is closed.'))
  assert.deepEqual(logged, [])
  reportError('Plan object request failed', new PlanRoomError(500, SECRET))
  onlyLog('Plan object request failed')
})

async function callTool(db: D1Database, name: string, args: Record<string, unknown>) {
  const server = createHostedPlanTools({ env: envWith(db), origin: BASE, user: { id: 'alice', tier: 'free' }, version: '0.0.0' })
  const client = new Client({ name: 'test', version: '1.0.0' })
  const [left, right] = ClientTransport.createLinkedPair()
  await Promise.all([server.connect(right as never), client.connect(left)])
  try {
    return (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> }
  } finally {
    await client.close()
  }
}

test('an unexpected MCP tool error is logged once, and a refusal is not', async () => {
  const failed = await callTool(brokenDb(SECRET), 'set_mode', { plan: PLAN, mode: 'watch' })
  assert.equal(failed.isError, true)
  assert.equal(failed.content[0]?.text, SECRET)
  onlyLog('MCP tool failed')

  logged = []
  const none = { bind: () => none, first: async () => null }
  const refused = await callTool({ prepare: () => none } as unknown as D1Database, 'set_mode', { plan: PLAN, mode: 'watch' })
  assert.equal(refused.isError, true)
  assert.match(refused.content[0]?.text ?? '', /No plan with that id/)
  const invalid = await callTool({ prepare: () => none } as unknown as D1Database, 'serve_plan', { source: `# ${SECRET}\n\n<phase` })
  assert.equal(invalid.isError, true)
  assert.deepEqual(logged, [])
})

function waitDb(): D1Database {
  const sqlite = new Database(':memory:')
  for (const sql of MCP_WAIT_TASKS_SQL) sqlite.exec(sql)
  return d1Over(sqlite)
}

test('a background wait logs a fault, not a refusal or the running limit', async () => {
  const db = waitDb()
  const poll = async (error: Error) => {
    const task = await startHostedWait(db, 'alice', PLAN, 60_000)
    const done = await hostedTaskBackend(db, 'alice', async () => {
      throw error
    }).get(task.id)
    assert.equal(done?.status, 'completed')
    assert.equal(done?.result?.isError, true)
    return (done?.result?.content[0] as { text: string }).text
  }
  assert.equal(await poll(new ExpectedError('No plan with that id')), 'No plan with that id')
  assert.deepEqual(logged, [])
  assert.equal(await poll(new Error(SECRET)), SECRET)
  onlyLog('MCP background wait failed')

  logged = []
  for (let index = 0; index < MAX_RUNNING_TASKS; index += 1) await startHostedWait(db, 'alice', PLAN, 60_000)
  const limit = await startHostedWait(db, 'alice', PLAN, 60_000).then(
    () => null,
    (error: unknown) => error,
  )
  reportError('MCP tool failed', limit)
  assert.match(String(limit), /waits are already running/)
  assert.deepEqual(logged, [])
})

test('only messages that cannot hold plan text are kept', () => {
  assert.equal(loggableError(new TypeError("Cannot read properties of undefined (reading 'title')")).message, "Cannot read properties of undefined (reading 'title')")
  for (const message of [`Cannot create property 'a' on string '${SECRET}'`, `Cannot use 'in' operator to search for 'a' in ${SECRET}`]) {
    const copy = loggableError(new TypeError(message))
    assert.equal(copy.name, 'TypeError')
    assert.equal(copy.message, '(message withheld)')
    assert.ok(!copy.stack?.includes(SECRET))
  }
  assert.equal(loggableError(SECRET).message, 'A value that is not an Error was thrown')
})
