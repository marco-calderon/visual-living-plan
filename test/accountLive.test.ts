import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mock, test } from 'bun:test'
import { Database } from 'bun:sqlite'
import { liveRetryDelay } from '../client/liveAccount.ts'
import { createHostApp, type HostEnv } from '../src/host/app.ts'

const PLAN = 'garden-0001'
const migration = (file: string) => readFileSync(new URL(`../src/migrations/${file}`, import.meta.url), 'utf8')

/** A hosted app that notes each account it tells about a change, and what D1 held then. */
function hostedApp() {
  const sqlite = new Database(':memory:')
  for (const file of ['0001_auth.sql', '0002_user_settings.sql', '0003_plan_versions.sql', '0004_one_schema.sql', '0005_plan_changes.sql']) sqlite.exec(migration(file))
  sqlite.run(`INSERT INTO plans (id, user_id, token, title, mode, status, started_at, heartbeat_at, meta) VALUES (?, 'owner', 't', 'Garden', 'watch', 'running', 1000, 1000, '{}')`, [PLAN])
  const statement = (sql: string) => {
    const run = (...values: unknown[]) => ({
      first: async () => sqlite.prepare(sql).get(...(values as never[])) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...(values as never[])) }),
      run: async () => ({ success: true, meta: { changes: sqlite.prepare(sql).run(...(values as never[])).changes } }),
    })
    return { ...run(), bind: run }
  }
  const seq = () => (sqlite.prepare(`SELECT seq FROM plan_changes WHERE user_id = 'owner'`).get() as { seq: number }).seq
  const told: Array<{ account: string; seq: number }> = []
  const state = { away: false, refused: false }
  const env = {
    DB: { prepare: statement, batch: (all: Array<{ run(): Promise<unknown> }>) => Promise.all(all.map((entry) => entry.run())) },
    PLANS: { idFromName: (name: string) => name, get: () => ({ fetch: async () => (state.refused ? new Response('Too large', { status: 413 }) : Response.json({ ok: true, revision: 1, mode: 'review' })) }) },
    ACCOUNTS: {
      idFromName: (name: string) => name,
      get: (account: string) => ({
        fetch: async () => {
          if (state.away) throw new Error('Network connection lost.')
          told.push({ account, seq: seq() })
          return new Response(null, { status: 204 })
        },
      }),
    },
    BETTER_AUTH_SECRET: 'local-dev-secret-at-least-32-characters',
  } as unknown as HostEnv
  const app = createHostApp(env, { auth: () => ({ api: { getSession: async () => ({ user: { id: 'owner', email: 'olive@example.com', tier: 'pro' }, session: { token: 't' } }) } }) as never })
  const call = (method: string, path: string, body?: unknown) =>
    app.fetch(new Request(`https://plans.example${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }))
  return { call, told, seq, state }
}

const WRITES: Array<[string, string, unknown?]> = [
  ['POST', '/api/plans', { cloudId: PLAN, title: 'Garden 2', markdown: '# Garden 2\n' }],
  ['PUT', `/plans/${PLAN}/source`, { markdown: '# Garden 3\n', revision: 1, title: 'Garden 3' }],
  ['PUT', `/plans/${PLAN}/api/plan-mdx/source`, { base: '# Garden 3\n', source: '# Garden 4\n' }],
  ['POST', `/plans/${PLAN}/api/interactions/beds`, { value: 'four' }],
  ['POST', `/plans/${PLAN}/api/mode`, { mode: 'review' }],
  ['POST', `/plans/${PLAN}/api/review`, { decision: 'approve' }],
  ['PUT', `/plans/${PLAN}/api/execution`, {}],
  ['PUT', `/api/account/plans/${PLAN}/project`, { project: 'Yard' }],
  ['PUT', '/api/account/projects/plans', { plans: [PLAN], project: 'Orchard' }],
  ['POST', '/api/account/projects', { name: 'Greenhouse' }],
  ['PUT', '/api/account/projects', { project: 'Orchard', look: { color: 'green', icon: 'sprout' } }],
  ['PUT', '/api/account/projects', { project: 'Orchard', name: 'Meadow' }],
  ['DELETE', `/plans/${PLAN}`],
  ['DELETE', `/api/account/plans/${PLAN}`],
]

test('every write that changes the lists tells the open pages once, after its last database write', async () => {
  const { call, told, seq } = hostedApp()
  for (const [method, path, body] of WRITES) {
    told.length = 0
    const response = await call(method, path, body)
    assert.ok(response.ok, `${method} ${path}: ${response.status} ${await response.clone().text()}`)
    assert.deepEqual(told, [{ account: 'owner', seq: seq() }], `${method} ${path}`)
  }
})

test('a read or a refused write tells nobody, and a failed notice does not fail the write', async () => {
  const { call, told, state } = hostedApp()
  assert.equal((await call('GET', '/api/account/projects')).status, 200)
  assert.equal((await call('PUT', '/api/account/projects', { project: 'Nowhere', name: 'Here' })).status, 404)
  assert.deepEqual(told, [])
  state.away = true
  assert.equal((await call('POST', '/api/account/projects', { name: 'Greenhouse' })).status, 201)
})

test('a plan whose storage refuses it still shows on the open pages, because its row is written', async () => {
  const { call, told, seq, state } = hostedApp()
  state.refused = true
  assert.equal((await call('POST', '/api/plans', { cloudId: PLAN, title: 'Garden 2', markdown: '# Garden 2\n' })).status, 413)
  assert.deepEqual(told, [{ account: 'owner', seq: seq() }])
})

test('an account object tells every open page, and the oldest page gives way at the limit', async () => {
  mock.module('cloudflare:workers', () => ({
    DurableObject: class {
      constructor(
        readonly ctx: unknown,
        readonly env: unknown,
      ) {}
    },
  }))
  const scope = globalThis as unknown as Record<string, unknown>
  scope.WebSocketRequestResponsePair ??= class {}
  class Socket {
    readyState = 1
    sent: string[] = []
    closed: number | null = null
    at: unknown = null
    send(data: string) {
      if (this.readyState !== 1) throw new Error('closed')
      this.sent.push(data)
    }
    close(code: number) {
      this.closed = code
      this.readyState = 2
    }
    serializeAttachment(value: unknown) {
      this.at = value
    }
    deserializeAttachment() {
      return this.at
    }
  }
  const { AccountObject, ACCOUNT_PAGES_LIMIT, PLANS_CHANGED, REPLACED_CODE } = await import('../src/host/accountObject.ts')
  const sockets: Socket[] = Array.from({ length: ACCOUNT_PAGES_LIMIT }, (_, index) => Object.assign(new Socket(), { at: 1000 - index }))
  const before = scope.WebSocketPair
  const SavedResponse = globalThis.Response
  scope.WebSocketPair = class {
    0 = new Socket()
    1 = new Socket()
  }
  // Only workerd allows a 101 answer.
  scope.Response = class extends SavedResponse {
    constructor(body: BodyInit | null, init: ResponseInit = {}) {
      super(body, init.status === 101 ? { status: 200 } : init)
    }
  }
  try {
    const object = new AccountObject(
      { setWebSocketAutoResponse: () => undefined, getWebSockets: () => sockets, acceptWebSocket: (socket: Socket) => void sockets.unshift(socket) } as never,
      {},
    )
    await object.fetch(new Request('https://account.internal/live', { headers: { upgrade: 'websocket' } }))
    assert.deepEqual(
      sockets.filter((socket) => socket.closed !== null).map((socket) => [socket.at, socket.closed]),
      [[1000 - ACCOUNT_PAGES_LIMIT + 1, REPLACED_CODE]],
    )
    assert.equal((await object.fetch(new Request('https://account.internal/changed', { method: 'POST' }))).status, 204)
    assert.equal(sockets.filter((socket) => socket.sent[0] === PLANS_CHANGED).length, ACCOUNT_PAGES_LIMIT)
  } finally {
    scope.WebSocketPair = before
    scope.Response = SavedResponse
  }
})

test('a page waits longer after each failure, up to a minute', () => {
  assert.deepEqual([0, 1, 2, 10].map(liveRetryDelay), [1000, 2000, 4000, 60_000])
})
