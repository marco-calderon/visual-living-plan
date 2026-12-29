import assert from 'node:assert/strict'
import { mock, test } from 'bun:test'
import { Database } from 'bun:sqlite'

const PLAN = 'idle-plan-0001'

/** A plan object with a dashboard row, and an alarm the test can fire. */
async function planObject() {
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
  const row = { status: 'running' as string | null, deletedAt: null as number | null, reads: 0, leases: 0, connected: [] as unknown[], listed: true, told: 0, fail: false, beforeAnswer: () => {} }
  const alarms: number[] = []
  const sockets: Array<{ readyState: number }> = []
  const ctx = {
    storage: {
      sql: {
        exec: (query: string, ...bindings: unknown[]) => {
          const rows = sqlite.prepare(query).all(...(bindings as never[]))
          return { toArray: () => rows }
        },
      },
      setAlarm: async (at: number) => void alarms.push(at),
    },
    setWebSocketAutoResponse: () => undefined,
    getWebSockets: () => sockets,
    getTags: () => ['agent'],
    waitUntil: () => undefined,
  }
  const DB = {
    prepare: (query: string) => ({
      bind: (...values: unknown[]) => ({
        first: async () => {
          if (query.startsWith('SELECT user_id')) return { user_id: 'owner' }
          assert.match(query, /SELECT status, .*deletedAt.* FROM plans/)
          row.reads += 1
          if (row.fail) throw new Error('D1 is away')
          row.beforeAnswer()
          return row.status === null ? null : { status: row.status, deleted_at: row.deletedAt }
        },
        run: async () => {
          if (query.includes('agentCheckedAt')) {
            if (query.includes("'$.agentConnected') = 1") && !row.listed) return { meta: { changes: 0 } }
            row.leases += 1
            row.connected.push(values[0])
            row.listed = values[0] === 'true'
          }
          return { meta: { changes: 1 } }
        },
      }),
    }),
  }
  const ACCOUNTS = {
    idFromName: (name: string) => name,
    get: () => ({
      fetch: async () => {
        row.told += 1
        return new Response(null, { status: 204 })
      },
    }),
  }
  const object = new PlanObject(ctx as never, { DB, ACCOUNTS } as never)
  const call = (method: string, path: string, body?: unknown) =>
    object.fetch(
      new Request(`https://plan.internal${path}`, {
        method,
        headers: { 'x-living-plan-id': PLAN, 'x-living-plan-actor': 'account' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const init = () => call('POST', '/internal/init', { token: 'plan-token', title: 'Plan', mode: 'watch', tier: 'pro', source: '# Plan\n' })
  assert.equal((await init()).status, 200)
  const setMeta = (key: string, value: string) => void sqlite.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, value)
  return {
    object,
    row,
    alarms,
    sockets,
    call,
    init,
    setMeta,
    /** What the old idle alarm left: the closed flag alone. */
    closeLikeOldAlarm: () => setMeta('closed', '1'),
    comment: () => call('POST', '/api/mode', { mode: 'comment', baseRevision: 0 }),
  }
}

test('a plan nobody used for days still takes changes', async () => {
  const plan = await planObject()
  plan.setMeta('last_seen', '0')
  await plan.object.alarm()
  assert.equal((await plan.comment()).status, 200)
  assert.deepEqual(plan.alarms, [])
})

test('an agent whose close was never heard leaves the dashboard row at the next alarm', async () => {
  const plan = await planObject()
  await plan.object.alarm()
  assert.deepEqual(plan.row.connected, ['false'])
  assert.equal(plan.row.told, 1)
  // The row says it already, as after a close that was heard.
  await plan.object.alarm()
  assert.deepEqual(plan.row.connected, ['false'])
  assert.equal(plan.row.told, 1)
})

test('the alarm keeps renewing the lease while an agent listens', async () => {
  const plan = await planObject()
  plan.sockets.push({ readyState: 1 })
  await plan.object.alarm()
  assert.equal(plan.alarms.length, 1)
  assert.equal(plan.row.leases, 1)
})

test('a plan an old idle alarm closed opens again, for the person and for the agent', async () => {
  for (const change of [
    ['POST', '/api/mode', { mode: 'comment', baseRevision: 0 }],
    ['PUT', '/source', { markdown: '# Plan 2\n', revision: 0 }],
  ] as const) {
    const plan = await planObject()
    plan.closeLikeOldAlarm()
    // The agent's upload carries the plan bearer.
    const response = await plan.object.fetch(
      new Request(`https://plan.internal${change[1]}`, {
        method: change[0],
        headers: { 'x-living-plan-id': PLAN, authorization: 'Bearer plan-token' },
        body: JSON.stringify(change[2]),
      }),
    )
    assert.equal(response.status, 200, await response.text())
    await plan.comment()
    assert.equal(plan.row.reads, 1)
  }
})

test('a plan someone closed stays closed, and its row is read at most once', async () => {
  const closed = await planObject()
  assert.equal((await closed.call('DELETE', '/')).status, 200)
  // The Worker writes the row after the object closes, so for a moment it still says running.
  assert.equal((await closed.comment()).status, 409)
  assert.equal(closed.row.reads, 0)

  // Closed by a request before a reason was saved.
  for (const status of ['executed', null]) {
    const older = await planObject()
    older.closeLikeOldAlarm()
    older.row.status = status
    const refused = await older.comment()
    assert.equal(refused.status, 409)
    assert.equal(await refused.text(), 'This plan is closed.')
    await older.comment()
    assert.equal(older.row.reads, 1)
  }

  // Published again, it is open.
  await closed.init()
  assert.equal((await closed.comment()).status, 200)
})

test('a plan deleted while its row stayed running does not open again', async () => {
  const plan = await planObject()
  plan.closeLikeOldAlarm()
  plan.row.deletedAt = 1
  assert.equal((await plan.comment()).status, 409)
  await plan.comment()
  assert.equal(plan.row.reads, 1)
})

test('a close that lands while the row is read wins', async () => {
  const plan = await planObject()
  plan.closeLikeOldAlarm()
  plan.row.beforeAnswer = () => plan.setMeta('close_reason', 'request')
  assert.equal((await plan.comment()).status, 409)
})

test('a failed row read keeps the plan closed, and the next request tries again', async () => {
  const plan = await planObject()
  plan.closeLikeOldAlarm()
  plan.row.fail = true
  const original = console.error
  console.error = () => undefined
  try {
    assert.equal((await plan.comment()).status, 409)
  } finally {
    console.error = original
  }
  plan.row.fail = false
  assert.equal((await plan.comment()).status, 200)
})
