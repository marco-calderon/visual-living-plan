import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { Database } from 'bun:sqlite'
import { createHostApp, type HostEnv } from '../src/host/app.ts'
import { saveHostedProgress, NO_PROGRESS } from '../src/host/hostedDashboard.ts'
import {
  applyChanges,
  changesPath,
  dashboardOf,
  plansByRange,
  FULL_READ_MS,
  withoutPlan,
  withPlansMoved,
  withProjectCreated,
  withProjectRenamed,
  type PlanChanges,
  type PlanCopy,
} from '../src/planSync.ts'
import type { ProgressPlan } from '../src/planSteps.ts'

const BASE = 'https://plans.example'
const DAY = 24 * 60 * 60_000
const FILES = ['0001_auth.sql', '0002_user_settings.sql', '0003_plan_versions.sql', '0004_one_schema.sql']
const migration = (file: string) => readFileSync(new URL(`../src/migrations/${file}`, import.meta.url), 'utf8')

/** A hosted app on an in-memory D1. `room` is what every plan object answers when it is measured. */
function hostedApp({ migrated = true } = {}) {
  const sqlite = new Database(':memory:')
  for (const file of FILES) sqlite.exec(migration(file))
  const addPlan = (id: string, { user = 'owner', meta = {} as Record<string, unknown>, endedAt = null as number | null } = {}) =>
    sqlite.run(
      `INSERT INTO plans (id, user_id, token, title, mode, status, started_at, heartbeat_at, ended_at, meta) VALUES (?, ?, 't', ?, 'watch', ?, 1000, 1000, ?, ?)`,
      [id, user, `Plan ${id}`, endedAt ? 'executed' : 'running', endedAt, JSON.stringify({ ...NO_PROGRESS, steps: { nodes: [], links: [] }, ...meta })],
    )
  addPlan('before-0001')
  if (migrated) sqlite.exec(migration('0005_plan_changes.sql'))
  const statement = (sql: string) => {
    const run = (...values: unknown[]) => ({
      first: async () => sqlite.prepare(sql).get(...(values as never[])) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...(values as never[])) }),
      run: async () => ({ success: true, meta: { changes: sqlite.prepare(sql).run(...(values as never[])).changes } }),
    })
    return { ...run(), bind: run }
  }
  const db = {
    prepare: statement,
    batch: (statements: Array<{ run(): Promise<unknown> }>) => Promise.all(statements.map((entry) => entry.run())),
  } as unknown as D1Database
  const room = { mode: 'watch', outcome: null as string | null }
  const env = {
    DB: db,
    PLANS: {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: async (request: Request) =>
          new URL(request.url).pathname === '/internal/progress' ? Response.json({ progress: NO_PROGRESS, steps: { nodes: [], links: [] }, ...room }) : Response.json({ ok: true }),
      }),
    } as unknown as HostEnv['PLANS'],
    BETTER_AUTH_SECRET: 'local-dev-secret-at-least-32-characters',
  }
  const appFor = (user: string | null) =>
    createHostApp(env, { auth: () => ({ api: { getSession: async () => (user ? { user: { id: user, email: `${user}@example.com` }, session: { token: 't' } } : null) } }) as never })
  const call = (method: string, path: string, body?: unknown, user: string | null = 'owner') =>
    appFor(user).fetch(new Request(`${BASE}${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }))
  let copy: PlanCopy | null = null
  /** Reads as a device does, and keeps its copy. */
  const sync = async (user = 'owner') => {
    const response = await call('GET', changesPath(copy, Date.now()), undefined, user)
    assert.equal(response.status, 200)
    const changes = (await response.json()) as PlanChanges
    copy = applyChanges(copy, changes, Date.now())
    return changes
  }
  return { sqlite, db, addPlan, call, sync, room, copy: () => copy! }
}

const ids = (changes: PlanChanges) => changes.plans.map((plan) => plan.id).sort()

test('a device reads every plan once, then only the plans that changed', async () => {
  const { sqlite, addPlan, call, sync, copy } = hostedApp()
  addPlan('garden-0001')
  addPlan('theirs-0001', { user: 'other' })
  addPlan('deleted-001', { meta: { deletedAt: 5 } })
  assert.equal((await call('GET', '/api/account/changes', undefined, null)).status, 401)

  const first = await sync()
  assert.deepEqual([first.full, ids(first), first.measuring], [true, ['before-0001', 'garden-0001'], 0])
  const none = await sync()
  assert.deepEqual([none.full, none.plans, none.removed, none.seq], [false, [], [], first.seq])

  sqlite.run(`UPDATE plans SET title = 'New title' WHERE id = 'garden-0001'`)
  sqlite.run(`UPDATE plans SET title = 'Not ours' WHERE id = 'theirs-0001'`)
  assert.deepEqual(ids(await sync()), ['garden-0001'])
  assert.equal(copy().plans.length, 2)
  assert.equal(copy().plans.find((plan) => plan.id === 'garden-0001')?.title, 'New title')

  addPlan('added-00001')
  assert.deepEqual(ids(await sync()), ['added-00001'])
  sqlite.run(`INSERT INTO plan_versions (id, plan_id, seq, title, body, created_at) VALUES ('v1', 'added-00001', 1, 'Published', 'text', 2000)`)
  assert.deepEqual((await sync()).plans.map((plan) => [plan.id, plan.title, plan.storedPath]), [['added-00001', 'Published', 'version 1']])

  assert.equal((await call('DELETE', '/api/account/plans/garden-0001')).status, 200)
  const removed = await sync()
  assert.deepEqual([removed.plans, removed.removed], [[], ['garden-0001']])
  assert.deepEqual(copy().plans.map((plan) => plan.id).sort(), ['added-00001', 'before-0001'])
})

test('an agent that only renews its lease is not a change, and one that connects is', async () => {
  const { sqlite, sync, copy } = hostedApp()
  await sync()
  const lease = (connected: boolean, at: number) =>
    sqlite.run(`UPDATE plans SET meta = json_set(meta, '$.agentConnected', json(?), '$.agentSeenAt', ?, '$.agentCheckedAt', ?) WHERE id = 'before-0001'`, [String(connected), at, at])
  lease(true, Date.now())
  assert.deepEqual(ids(await sync()), ['before-0001'])
  assert.equal(copy().plans[0]?.agentConnected, true)
  lease(true, Date.now() + 1)
  assert.deepEqual(ids(await sync()), [])
  // A lease that runs out, or comes back, writes nothing that counts as a change.
  lease(true, Date.now() - 60 * 60_000)
  assert.deepEqual(ids(await sync()), [])
  assert.equal(copy().plans[0]?.agentConnected, false)
  sqlite.run(`UPDATE plans SET title = 'Edited' WHERE id = 'before-0001'`)
  assert.deepEqual((await sync()).agents, [])
  lease(true, Date.now())
  assert.deepEqual(ids(await sync()), [])
  assert.equal(copy().plans[0]?.agentConnected, true)
  lease(false, Date.now() + 2)
  assert.deepEqual(ids(await sync()), ['before-0001'])
  assert.equal(copy().plans[0]?.agentConnected, false)
})

test('a copy of another account, or a number this database never gave, is replaced', async () => {
  const { addPlan, call, sync, copy } = hostedApp()
  addPlan('theirs-0001', { user: 'other' })
  await sync()
  const theirs = await sync('other')
  assert.deepEqual([theirs.full, ids(theirs)], [true, ['theirs-0001']])
  assert.deepEqual([copy().account, copy().plans.map((plan) => plan.id)], ['other', ['theirs-0001']])
  for (const after of ['9999', '-1', 'x', '']) {
    const body = (await (await call('GET', `/api/account/changes?account=owner&after=${after}`)).json()) as PlanChanges
    assert.equal(body.full, true, after)
  }
})

test('before its migration runs, every read is a full one', async () => {
  const { sync } = hostedApp({ migrated: false })
  for (let read = 0; read < 2; read += 1) {
    const changes = await sync()
    assert.deepEqual([changes.full, changes.seq, ids(changes)], [true, 0, ['before-0001']])
  }
})

test('a mode change and a verdict reach the list', async () => {
  const { call, sync, room, copy } = hostedApp()
  await sync()
  room.mode = 'review'
  assert.equal((await call('POST', '/plans/before-0001/api/mode', { mode: 'review' })).status, 200)
  assert.deepEqual(ids(await sync()), ['before-0001'])
  assert.deepEqual([copy().plans[0]?.mode, copy().plans[0]?.outcome], ['review', null])
  Object.assign(room, { mode: 'watch', outcome: 'approve' })
  assert.equal((await call('POST', '/plans/before-0001/api/review', { decision: 'approve' })).status, 200)
  await sync()
  assert.deepEqual([copy().plans[0]?.mode, copy().plans[0]?.outcome], ['watch', 'approve'])
})

test('progress saved without a review keeps the mode and the verdict', async () => {
  const { sqlite, db } = hostedApp()
  await saveHostedProgress(db, 'before-0001', NO_PROGRESS, 5, undefined, undefined, { mode: 'comment', outcome: 'deny' })
  await saveHostedProgress(db, 'before-0001', NO_PROGRESS, 6)
  const row = sqlite.query(`SELECT mode, heartbeat_at, json_extract(meta, '$.outcome') AS outcome FROM plans WHERE id = 'before-0001'`).get()
  assert.deepEqual(row, { mode: 'comment', heartbeat_at: 6, outcome: 'deny' })
})

test('projects follow moves, renames, and new names, and a page can leave the plans out of the account', async () => {
  const { call, sync, copy } = hostedApp()
  await sync()
  const names = () => dashboardOf(copy(), 'day').projects.map((project) => [project.name, project.plans])
  assert.equal((await call('POST', '/api/account/projects', { name: 'Trail guide' })).status, 201)
  await sync()
  assert.deepEqual(names(), [['Trail guide', 0]])
  await call('PUT', '/api/account/projects/plans', { plans: ['before-0001'], project: 'Trail guide' })
  assert.deepEqual(ids(await sync()), ['before-0001'])
  assert.deepEqual(names(), [['Trail guide', 1]])
  // A look reaches the device also when no plan changed, and goes with the new name.
  await call('PUT', '/api/account/projects', { project: 'Trail guide', look: { color: 'purple', icon: 'map' } })
  assert.deepEqual(ids(await sync()), [])
  assert.deepEqual(copy().looks, { 'trail guide': { color: 'purple', icon: 'map' } })
  await call('PUT', '/api/account/projects', { project: 'Trail guide', name: 'Maps' })
  await sync()
  assert.deepEqual(names(), [['Maps', 1]])
  assert.deepEqual(copy().looks, { maps: { color: 'purple', icon: 'map' } })

  const plans = async (path: string) => ((await (await call('GET', path)).json()) as { plans?: unknown[] }).plans?.length
  assert.deepEqual([await plans('/api/account'), await plans('/api/account?plans=none')], [1, undefined])
})

const now = new Date(2026, 5, 17, 12).getTime()
const plan = (id: string, ago: number, extra: Partial<ProgressPlan> = {}) =>
  ({ id, title: id, status: 'running', startedAt: now - ago, heartbeatAt: now - ago, lastActiveAt: now - ago, endedAt: null, durationMs: 0, directory: id, steps: null, project: null, ...extra }) as ProgressPlan
const copyOf = (plans: ProgressPlan[], extra: Partial<PlanCopy> = {}): PlanCopy => ({ account: 'owner', seq: 4, plans, created: [], measuring: 0, fullAt: now, ...extra })

test('the list has open plans and those finished in 30 days, and each period has those used in it', () => {
  const copy = copyOf([
    plan('today', 60_000),
    plan('week', 2 * DAY),
    plan('finished', 5 * DAY, { status: 'executed', endedAt: now - 60_000, durationMs: 7 }),
    plan('long-ago', 50 * DAY, { status: 'executed', endedAt: now - 40 * DAY }),
  ])
  for (const [period, used] of [['day', 2], ['week', 3]] as const) {
    const view = dashboardOf(copy, period, now)
    assert.deepEqual(view.plans.map((row) => row.id), ['today', 'week', 'finished'], period)
    assert.equal(view.summary.plans, used, period)
  }
  const all = dashboardOf(copy, 'all', now)
  assert.deepEqual([all.summary.plans, all.summary.label, all.summary.from], [3, 'All plans', 0])
  const ranges = plansByRange(all.plans, now)
  const ids = (rows: ProgressPlan[]) => rows.map((row) => row.id)
  assert.deepEqual(ids(ranges.day), ['today', 'finished'])
  assert.deepEqual(ids(ranges.week), ['today', 'week', 'finished'])
  assert.deepEqual(ids(ranges.month), ids(ranges.all))
  assert.equal(dashboardOf(copy, 'day', now + 5000).plans.find((row) => row.id === 'today')?.durationMs, 65_000)
})

test('the numbers count the chosen projects only, and the list stays whole', () => {
  const copy = copyOf([plan('a', 60_000, { project: 'Garden', pendingCount: 2 }), plan('b', 60_000, { project: 'garden' }), plan('c', 60_000, { pendingCount: 1 })])
  const count = (keys: string[]) => {
    const view = dashboardOf(copy, 'day', now, keys)
    return [view.plans.length, view.summary.plans, view.summary.running, view.summary.questions]
  }
  assert.deepEqual([count([]), count(['garden']), count([''])], [[3, 3, 3, 3], [3, 2, 2, 2], [3, 1, 1, 1]])
})

test('on the 31st the list goes back to the start of the month, so the month and its numbers agree', () => {
  const last = new Date(2026, 6, 31, 12).getTime()
  const done = (id: string, date: Date) => plan(id, 0, { status: 'executed', startedAt: date.getTime() - 1000, endedAt: date.getTime() })
  const view = dashboardOf(copyOf([done('first', new Date(2026, 6, 1, 9)), done('before', new Date(2026, 5, 30, 9))]), 'month', last)
  assert.deepEqual(plansByRange(view.plans, last).month.map((row) => row.id), ['first'])
  assert.equal(view.summary.plans, 1)
})

test('a copy is read in full while plans are measured, and once a day', () => {
  assert.equal(changesPath(null, now), '/api/account/changes')
  assert.equal(changesPath(copyOf([]), now), '/api/account/changes?account=owner&after=4')
  assert.equal(changesPath(copyOf([], { measuring: 3 }), now), '/api/account/changes')
  assert.equal(changesPath(copyOf([]), now + FULL_READ_MS), '/api/account/changes')
})

test('a change shows at once', () => {
  const copy = copyOf([plan('a', 1, { project: 'Garden' }), plan('b', 2)], { created: ['Garden', 'Maps'] })
  const projects = (next: PlanCopy) => [next.plans.map((row) => row.project), next.created]
  assert.deepEqual(projects(withPlansMoved(copy, ['b'], 'Maps')), [['Garden', 'Maps'], ['Garden', 'Maps']])
  assert.deepEqual(projects(withProjectRenamed(copy, 'garden', 'Yard')), [['Yard', null], ['Maps', 'Yard']])
  assert.deepEqual(projects(withProjectRenamed(copy, 'Garden', 'Maps')), [['Maps', null], ['Maps']])
  assert.deepEqual(projects(withProjectRenamed(copy, 'Garden', null)), [[null, null], ['Maps']])
  assert.deepEqual(withProjectCreated(copy, 'New').created, ['Garden', 'Maps', 'New'])
  // The local service sends its own list, which is old after a change.
  const local = { ...copy, projects: [{ name: 'Garden', plans: 1, lastUsedAt: 1, created: true }] }
  const names = (next: PlanCopy) => dashboardOf(next, 'day', now).projects.map((project) => project.name).sort()
  assert.deepEqual(names(local), ['Garden'])
  assert.deepEqual(names(withProjectCreated(local, 'New')), ['Garden', 'Maps', 'New'])
  assert.deepEqual(names(withProjectRenamed(local, 'Maps', 'Trails')), ['Garden', 'Trails'])
  assert.deepEqual(withoutPlan(copy, 'a').plans.map((row) => row.id), ['b'])
})
