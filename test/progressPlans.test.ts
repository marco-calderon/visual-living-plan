import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Database } from 'bun:sqlite'
import { createHostApp, type HostEnv } from '../src/host/app.ts'
import { ensurePlanVersions } from '../src/host/planVersions.ts'
import { parsePlan } from '../src/parse.ts'
import { FINISHED_PLANS_MS, measureSteps, readSteps, STEP_LIMIT, type ProgressPayload } from '../src/planSteps.ts'
import { NO_PROGRESS } from '../src/host/hostedDashboard.ts'
import { closeHostedPlan, registerHostedPlan } from '../src/registryClient.ts'
import { startRegistryServer } from '../src/registryService.ts'

const examplePath = new URL('../examples/rate-limit.plan.md', import.meta.url)
const example = () => parsePlan(readFileSync(examplePath, 'utf8'), 'rate-limit.plan.md', 'rate-limit')
const QUESTIONS = ['fail-mode', 'limits', 'rollout-notes', 'proceed-implement']

test('the steps are the graph of the Workflow tab, and a question asks until it is answered', () => {
  const plan = example()
  const steps = measureSteps(plan, [])
  assert.equal(steps.nodes.length, 9)
  assert.equal(steps.links.length, 8)
  assert.deepEqual(steps.nodes.filter((step) => step.asks).map((step) => step.id), QUESTIONS)
  assert.ok(steps.nodes.every((step) => step.ref), 'each step opens its part of the plan')

  const answered = measureSteps(plan, ['fail-mode'], { active: true, graph: { nodes: [{ id: 'observe', label: 'Observe', status: 'failed' }] } } as never)
  assert.deepEqual(answered.nodes.filter((step) => step.asks).map((step) => step.id), QUESTIONS.slice(1))
  assert.equal(answered.nodes.find((step) => step.id === 'fail-mode')?.status, 'done')
  assert.equal(answered.nodes.find((step) => step.id === 'observe')?.status, 'failed')
})

test('a stored copy is read as untrusted, and stays small', () => {
  assert.equal(readSteps(undefined), null)
  assert.equal(readSteps({ nodes: 'x' }), null)
  assert.deepEqual(readSteps({ nodes: [] }), { nodes: [], links: [] })
  const read = readSteps({
    nodes: [{ id: 'a', label: 'x'.repeat(500), status: 'odd', extra: 1 }, { id: 'a', label: 'Again' }, null, { label: 'No id' }, { id: 'b', status: 'done', asks: 'yes' }],
    links: [{ from: 'a', to: 'b', label: ' retry ', fromSide: 'top', toSide: 'inside' }, { from: 'a', to: 'gone' }, null],
  })
  assert.equal(read?.nodes[0]?.label.length, 160)
  assert.equal(read?.nodes[0]?.status, 'pending')
  assert.deepEqual(read?.nodes[1], { id: 'b', label: 'b', status: 'done' })
  assert.deepEqual(read?.links, [{ from: 'a', to: 'b', label: 'retry', fromSide: 'top' }])
  // Ids and refs come from the plan too. A long one is replaced, and its links still hold.
  const long = 'i'.repeat(3000)
  const short = readSteps({ nodes: [{ id: long, ref: long }, { id: `${long}2`, label: `${'x'.repeat(158)}😀😀` }], links: [{ from: long, to: `${long}2` }] })!
  assert.ok(JSON.stringify(short).length < 800)
  assert.deepEqual(short.links, [{ from: short.nodes[0]!.id, to: short.nodes[1]!.id }])
  assert.notEqual(short.nodes[0]!.id, short.nodes[1]!.id)
  assert.equal(short.nodes[0]!.ref, undefined)
  assert.doesNotMatch(short.nodes[1]!.label, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
  assert.deepEqual(readSteps(short), short)
  assert.equal(readSteps({ nodes: Array.from({ length: 500 }, (_, index) => ({ id: `s${index}` })) })?.nodes.length, STEP_LIMIT)
})

const migration = (file: string) => readFileSync(new URL(`../src/migrations/${file}`, import.meta.url), 'utf8')

/** A hosted app with two accounts on an in-memory D1. Plan objects answer with the example plan's steps. */
async function hostedApp() {
  const sqlite = new Database(':memory:')
  for (const file of ['0001_auth.sql', '0002_user_settings.sql', '0003_plan_versions.sql', '0004_one_schema.sql', '0005_plan_changes.sql']) sqlite.exec(migration(file))
  const statementFor = (sql: string) => {
    const run = (...values: unknown[]) => ({
      first: async () => sqlite.prepare(sql).get(...(values as never[])) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...(values as never[])), meta: { changes: 0 } }),
      run: async () => ({ success: true, meta: { changes: sqlite.prepare(sql).run(...(values as never[])).changes } }),
    })
    return { ...run(), bind: run }
  }
  const db = {
    prepare: statementFor,
    batch: (statements: Array<{ all(): Promise<unknown> }>) => Promise.all(statements.map((statement) => statement.all())),
    exec: async (sql: string) => sqlite.exec(sql),
  } as unknown as D1Database
  await ensurePlanVersions(db)
  const stamp = new Date().toISOString()
  const later = new Date(Date.now() + 3_600_000).toISOString()
  for (const id of ['owner', 'other']) {
    sqlite.run('INSERT INTO user (id, name, email, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?)', [id, id, `${id}@example.com`, stamp, stamp])
    sqlite.run('INSERT INTO session (id, expiresAt, token, createdAt, updatedAt, userId) VALUES (?, ?, ?, ?, ?, ?)', [`s-${id}`, later, `${id}-token`, stamp, stamp, id])
  }
  const measured: string[] = []
  const steps = measureSteps(example(), [])
  const app = createHostApp({
    DB: db,
    PLANS: {
      idFromName: (name: string) => name,
      get: (id: unknown) => ({
        async fetch(request: Request) {
          if (new URL(request.url).pathname !== '/internal/progress') return new Response('missing', { status: 404 })
          measured.push(String(id))
          if (String(id).startsWith('broken')) return new Response('gone', { status: 500 })
          return Response.json({ progress: { ...NO_PROGRESS, phaseTotal: 3, phaseDone: 1, pendingCount: 4, completionState: 'in_progress' }, steps })
        },
      }),
    } as unknown as HostEnv['PLANS'],
    BETTER_AUTH_SECRET: 'local-dev-secret-at-least-32-characters',
  })
  const addPlan = (id: string, { user = 'owner', endedAt = null as number | null, meta = {} as Record<string, unknown> } = {}) =>
    sqlite.run(
      `INSERT INTO plans (id, user_id, token, title, mode, status, started_at, heartbeat_at, ended_at, meta) VALUES (?, ?, 't', ?, 'watch', ?, 1, 1, ?, ?)`,
      [id, user, `Plan ${id}`, endedAt ? 'executed' : 'running', endedAt, JSON.stringify(meta)],
    )
  const get = (path: string, token?: string) => app.fetch(new Request(`https://plans.example${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }))
  const read = async () => {
    const response = await get('/api/account/progress', 'owner-token')
    assert.equal(response.status, 200)
    return (await response.json()) as ProgressPayload
  }
  const metaOf = (id: string) => JSON.parse((sqlite.query('SELECT meta FROM plans WHERE id = ?').get(id) as { meta: string }).meta) as Record<string, unknown>
  return { addPlan, get, read, metaOf, measured }
}

test('the hosted answer with steps lists the account open plans and those finished lately', async () => {
  const { addPlan, get, read } = await hostedApp()
  addPlan('open', { meta: { project: 'Garden' } })
  addPlan('lately', { endedAt: Date.now() - 86_400_000 })
  addPlan('long-ago', { endedAt: Date.now() - FINISHED_PLANS_MS - 1000 })
  addPlan('deleted', { meta: { deletedAt: 5 } })
  addPlan('theirs', { user: 'other' })
  assert.equal((await get('/api/account/progress')).status, 401)
  const body = await read()
  assert.deepEqual(body.plans.map((plan) => plan.id).sort(), ['lately', 'open'])
  assert.equal(body.plans.find((plan) => plan.id === 'open')?.project, 'Garden')
})

test('a plan without saved steps is measured once, some on each read, and a failure waits an hour', async () => {
  const { addPlan, get, read, metaOf, measured } = await hostedApp()
  for (let index = 0; index < 14; index += 1) addPlan(`old-${index}`, { meta: { tier: 'pro', projectChoice: 'Garden' } })
  addPlan('broken')
  const first = await read()
  assert.equal(measured.length, 12)
  assert.equal(first.measuring, 3)
  assert.ok(first.plans.filter((plan) => plan.steps === null).length >= 3)
  const second = await read()
  assert.equal(second.measuring, 0)
  assert.deepEqual(second.plans.filter((plan) => plan.steps === null).map((plan) => plan.id), ['broken'])
  assert.equal(second.plans.find((plan) => plan.id === 'old-3')?.steps?.nodes.length, 9)
  await read()
  assert.equal(measured.length, 15, 'each plan was measured once')
  assert.equal(new Set(measured).size, 15)

  // The other keys stay, and the dashboard's answer carries no steps.
  const meta = metaOf('old-3')
  assert.deepEqual([meta.tier, meta.projectChoice], ['pro', 'Garden'])
  assert.ok(readSteps(meta.steps))
  assert.equal(typeof metaOf('broken').stepsBackfillFailedAt, 'number')
  const dashboard = await (await get('/api/account/dashboard?period=month', 'owner-token')).text()
  assert.match(dashboard, /old-3/)
  assert.doesNotMatch(dashboard, /Confirm limiter design/)
})

test('the local service answers the same page, also for a plan that is closed', async () => {
  const home = await mkdtemp(join(tmpdir(), 'live-plan-progress-'))
  const planPath = join(home, 'rollout.plan.md')
  await copyFile(examplePath, planPath)
  const registry = await startRegistryServer({ home, port: 0, token: 'test-token-value' })
  const read = async () => (await (await fetch(new URL('/api/progress', registry.url))).json()) as PlanCopy
  try {
    const old = await fetch(new URL('/progress', registry.url), { redirect: 'manual' })
    assert.equal(old.status, 302)
    assert.equal(new URL(old.headers.get('location')!, registry.url).pathname, '/dashboard')
    const empty = await read()
    assert.deepEqual([empty.plans, empty.measuring, empty.projects, empty.created], [[], 0, [], []])
    assert.deepEqual([empty.summaries?.day.plans, empty.summaries?.week.label], [0, 'This week'])

    const hosted = await registerHostedPlan(registry.url, registry.token, { planPath, mode: 'watch' })
    await fetch(new URL('api/interactions/fail-mode', hosted.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'choice', id: 'fail-mode', optionId: 'open', label: 'Fail open' }),
    })
    const open = await read()
    assert.equal(open.plans.length, 1)
    assert.deepEqual([open.summaries?.day.running, open.summaries?.month.started], [1, 1])
    assert.deepEqual(open.plans[0]?.steps?.nodes.filter((step) => step.asks).map((step) => step.id), QUESTIONS.slice(1))

    await closeHostedPlan(registry.url, registry.token, hosted.id)
    const closed = await read()
    assert.equal(closed.plans.length, 1)
    assert.notEqual(closed.plans[0]?.status, 'running')
    // The answer is in the saved steps. The plan's file does not have it.
    assert.equal(closed.plans[0]?.steps?.nodes.find((step) => step.id === 'fail-mode')?.status, 'done')
  } finally {
    await registry.close()
    await rm(home, { recursive: true, force: true })
  }
})
