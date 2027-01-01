import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Database } from 'bun:sqlite'
import { fileURLToPath } from 'node:url'
import { agentSlotsFull, allows } from '../src/host/access.ts'
import { sessionFromToken } from '../src/host/auth.ts'
import { mergeAccountSettings, readAccountSettings, saveAccountSettings } from '../src/host/accountSettings.ts'
import { BACKFILL_RETRY_MS, NO_PROGRESS, backfillDue, hostedDashboard, hostedProgress, saveBackfillFailure, saveHostedProgress } from '../src/host/hostedDashboard.ts'
import { LATEST_PLAN_VERSION_SQL, PLAN_STEPS_SQL, PLAN_VERSION_LIMIT, ensurePlanVersions, publishPlanVersion, readPlanVersion } from '../src/host/planVersions.ts'
import type { HostedPlanRow } from '../src/host/hostedDashboard.ts'
import {
  ackEvents,
  closePlan,
  executionView,
  initPlan,
  planView,
  putExecution,
  pendingEvents,
  planHosted,
  planProgress,
  putSource,
  touchPlan,
  StaleRevision,
  submitInteraction,
  addressComment,
  liveExecution,
  markCommentAddressing,
  submitComment,
  type PlanSql,
} from '../src/host/planRoom.ts'
import { type RegistryLock } from '../src/registryLock.ts'
import { localServiceUrl, rewriteToBindUrl } from '../src/registryClient.ts'


test('a published cloud plan keeps the latest 10 documents', async () => {
  const db = new Database(':memory:')
  const store = d1Of(db)
  for (let n = 1; n <= PLAN_VERSION_LIMIT + 1; n += 1) {
    const saved = await publishPlanVersion(store, {
      planId: 'plan1234',
      userId: 'user-1',
      title: 'Demo',
      source: `# v${n}\n`,
      now: n,
    })
    assert.equal(saved.stored, true)
    assert.equal(saved.seq, n)
  }
  const same = await publishPlanVersion(store, {
    planId: 'plan1234',
    userId: 'user-1',
    title: 'Demo',
    source: `# v${PLAN_VERSION_LIMIT + 1}\n`,
  })
  assert.equal(same.stored, false)
  assert.equal(same.seq, PLAN_VERSION_LIMIT + 1)
  const renamed = await publishPlanVersion(store, {
    planId: 'plan1234',
    userId: 'user-1',
    title: 'Renamed',
    source: `# v${PLAN_VERSION_LIMIT + 1}\n`,
    now: 20,
  })
  assert.equal(renamed.stored, true)
  assert.equal(renamed.seq, PLAN_VERSION_LIMIT + 2)
  assert.equal(await readPlanVersion(store, 'plan1234', 1), null)
  assert.equal(await readPlanVersion(store, 'plan1234', 2), null)
  const kept = await readPlanVersion(store, 'plan1234', 3)
  assert.equal(kept?.source, '# v3\n')
  const latest = await readPlanVersion(store, 'plan1234', 'latest')
  assert.equal(latest?.seq, PLAN_VERSION_LIMIT + 2)
  assert.equal(latest?.title, 'Renamed')
  const count = db.query('SELECT COUNT(*) AS n FROM plan_versions').get() as { n: number }
  assert.equal(count.n, PLAN_VERSION_LIMIT)
})

test('a hosted plan is listed when the versions table was missing', async () => {
  const db = new Database(':memory:')
  db.exec(`CREATE TABLE plans (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    token TEXT,
    title TEXT NOT NULL,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    plan_path TEXT,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    heartbeat_at INTEGER NOT NULL,
    meta TEXT NOT NULL
  )`)
  const now = Date.UTC(2026, 9, 31, 18, 0, 0)
  db.query(
    `INSERT INTO plans (id, user_id, token, title, mode, status, plan_path, started_at, ended_at, heartbeat_at, meta)
     VALUES (?, ?, ?, ?, ?, 'running', NULL, ?, NULL, ?, ?)`,
  ).run('rate-limit-rollout', 'user-1', 'token', 'Rate limiting rollout', 'watch', now, now, JSON.stringify({ tier: 'pro' }))
  const store = d1Of(db)
  await ensurePlanVersions(store)
  const before = await store.prepare(LATEST_PLAN_VERSION_SQL).bind('user-1').all<HostedPlanRow>()
  assert.equal(before.results?.[0]?.id, 'rate-limit-rollout')
  assert.equal(before.results?.[0]?.version_seq ?? null, null)
  const saved = await publishPlanVersion(store, {
    planId: 'rate-limit-rollout',
    userId: 'user-1',
    title: 'Rate limiting rollout',
    source: '# Rate limiting rollout\n',
    now,
  })
  assert.equal(saved.stored, true)
  assert.equal(saved.seq, 1)
  const after = await store.prepare(LATEST_PLAN_VERSION_SQL).bind('user-1').all<HostedPlanRow>()
  const payload = hostedDashboard(after.results ?? [], 'day', 'https://plan.example', now + 1000)
  assert.equal(payload.summary.running, 1)
  assert.equal(payload.plans[0]?.title, 'Rate limiting rollout')
  assert.equal(payload.plans[0]?.status, 'running')
  const plan = payload.plans[0] as { fileUrl?: string; historyUrl?: string }
  assert.equal(plan.fileUrl, '/plans/rate-limit-rollout/document')
  assert.equal(plan.historyUrl, '/plans/rate-limit-rollout/history')
})

test('the hosted dashboard lists a stored plan', () => {
  const now = Date.UTC(2026, 9, 30, 18, 0, 0)
  const payload = hostedDashboard(
    [
      {
        id: 'plan1234',
        title: 'Demo',
        mode: 'watch',
        ended_at: null,
        started_at: now - 60_000,
        version_seq: 3,
        version_title: 'Demo',
        version_at: now - 1000,
      },
    ],
    'day',
    'https://plans.example',
    now,
  )
  assert.equal(payload.summary.running, 1)
  assert.equal(payload.summary.executed, 0)
  assert.equal(payload.plans[0]?.status, 'running')
  assert.equal(payload.plans[0]?.executionStep, 'version 3')
  assert.equal(payload.plans[0]?.directory, '/plans/plan1234/')
  const plan = payload.plans[0] as { fileUrl?: string; historyUrl?: string }
  assert.equal(plan.fileUrl, '/plans/plan1234/document')
  assert.equal(plan.historyUrl, '/plans/plan1234/history')
})

test('the account session token from sign-in is accepted without a browser cookie', async () => {
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE user (id TEXT PRIMARY KEY, name TEXT, email TEXT, tier TEXT);
    CREATE TABLE session (id TEXT PRIMARY KEY, token TEXT, userId TEXT, expiresAt TEXT);
  `)
  const store = d1Of(db)
  db.query('INSERT INTO user (id, name, email, tier) VALUES (?, ?, ?, ?)').run('user-1', 'Person', 'person@example.com', 'free')
  db.query('INSERT INTO session (id, token, userId, expiresAt) VALUES (?, ?, ?, ?)').run('s1', 'session-token', 'user-1', new Date(Date.now() + 60_000).toISOString())
  const session = await sessionFromToken(store, 'session-token')
  assert.equal(session?.user.email, 'person@example.com')
  assert.equal(session?.session.token, 'session-token')
  db.query('UPDATE session SET expiresAt = ? WHERE token = ?').run(new Date(Date.now() - 1000).toISOString(), 'session-token')
  assert.equal(await sessionFromToken(store, 'session-token'), null)
  assert.equal(await sessionFromToken(store, 'plan-token'), null)
})

test('account settings stay on the hosted database', async () => {
  const db = new Database(':memory:')
  const saved = await saveAccountSettings(d1Of(db), 'user-1', { accent: '#b45309', pageWidth: 'full', wrapCode: true, diffsTheme: 'nope' })
  assert.equal(saved.accent, '#b45309')
  assert.equal(saved.pageWidth, 'full')
  assert.equal(saved.wrapCode, true)
  assert.equal(saved.diffsTheme, 'pierre')
  const again = await readAccountSettings(d1Of(db), 'user-1')
  assert.deepEqual(again, saved)
  const kept = mergeAccountSettings(again, { accent: 'not-a-color' })
  assert.equal(kept.accent, '#b45309')
})

function d1Of(db: Database): D1Database {
  return {
    prepare(sql: string) {
      const run = (...values: unknown[]) => {
        const statement = db.query(sql)
        return {
          async first<T>() {
            return (statement.get(...(values as never[])) as T | null) ?? null
          },
          async run() {
            statement.run(...(values as never[]))
            return { success: true }
          },
          async all<T>() {
            return { results: statement.all(...(values as never[])) as T[] }
          },
        }
      }
      return { ...run(), bind: (...values: unknown[]) => run(...values) }
    },
  } as unknown as D1Database
}

function sqlOf(db: Database): PlanSql {
  return {
    exec(query, ...bindings) {
      const statement = db.query(query)
      if (query.trim().toLowerCase().startsWith('select')) {
        return { toArray: () => statement.all(...bindings) as Array<Record<string, unknown>> }
      }
      statement.run(...bindings)
      return { toArray: () => [] }
    },
  }
}

test('an https plan URL is not rewritten onto the local registry', async () => {
  const home = await mkdtemp(join(tmpdir(), 'living-plan-cloud-'))
  const lock: RegistryLock = {
    pid: process.pid,
    port: 9477,
    host: '127.0.0.1',
    url: 'http://127.0.0.1:9477',
    token: 'registry-token',
    startedAt: Date.now(),
  }
  await writeFile(join(home, 'registry.json'), JSON.stringify(lock))
  const published = 'https://plans.example/plans/abc12345/'
  assert.equal(rewriteToBindUrl(lock, published), published)
  assert.equal(await localServiceUrl(published, home), published)
  await rm(home, { recursive: true, force: true })
})

test('plan room stores a submission until it is acked', () => {
  const db = new Database(':memory:')
  const sql = sqlOf(db)
  initPlan(sql, { token: 'plan-token', title: 'Demo', mode: 'watch', tier: 'free', source: '# Demo\n' })
  assert.throws(() => putSource(sql, { markdown: '# Next\n', revision: 3 }), StaleRevision)
  const saved = putSource(sql, { markdown: '# Next\n', revision: 0 })
  assert.equal(saved.revision, 1)
  const sent = submitInteraction(sql, 'choice', { kind: 'choice', id: 'choice', optionId: 'a', label: 'A' })
  assert.equal(sent.outbound[0]?.event, 'notice')
  assert.equal(pendingEvents(sql).length, 1)
  const id = String((sent.outbound[0]?.data as { id: string }).id)
  ackEvents(sql, [id])
  assert.equal(pendingEvents(sql).length, 0)
})

test('plan room measures progress from its source, answers, and live run', async () => {
  const db = new Database(':memory:')
  const sql = sqlOf(db)
  const source = readFileSync(new URL('../examples/rate-limit.plan.md', import.meta.url), 'utf8')
  initPlan(sql, { token: 'plan-token', title: 'Rate limiting rollout', mode: 'watch', tier: 'free', source })
  const measured = await planProgress(sql)
  const first = measured?.progress
  assert.equal(first?.phaseTotal, 3)
  assert.equal(first?.interactionTotal, 4)
  assert.equal(first?.completionRatio, 21)
  assert.equal(first?.completionState, 'in_progress')

  submitInteraction(sql, 'fail-mode', { kind: 'choice', id: 'fail-mode', optionId: 'open', label: 'Open' })
  putExecution(sql, { active: true, graph: { nodes: [{ id: 'implement', label: 'Implement', status: 'done' }] } })
  const after = await planProgress(sql)
  const later = after?.progress
  assert.equal(later?.interactionDone, 1)
  assert.equal(later?.phaseDone, 2)
  // Phases 1 + 1 + 0, one answer: 3 of 7.
  assert.equal(later?.completionRatio, 43)

  // The plan's steps are measured in the same read.
  const step = (at: typeof after, id: string) => at?.steps.nodes.find((node) => node.id === id)
  assert.deepEqual([step(measured, 'fail-mode')?.asks, step(measured, 'implement')?.status], [true, 'active'])
  assert.deepEqual([step(after, 'fail-mode')?.asks, step(after, 'fail-mode')?.status, step(after, 'implement')?.status], [undefined, 'done', 'done'])

  // Old tag syntax does not parse.
  putSource(sql, { markdown: '{% phase id="x" %}', revision: planView(sql).revision })
  assert.equal(await planProgress(sql), null)
})

test('the hosted dashboard shows the progress saved on the plan row', async () => {
  const db = new Database(':memory:')
  db.exec(`CREATE TABLE plans (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    token TEXT,
    title TEXT NOT NULL,
    mode TEXT NOT NULL,
    status TEXT NOT NULL,
    plan_path TEXT,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    heartbeat_at INTEGER NOT NULL,
    meta TEXT NOT NULL
  )`)
  const now = Date.UTC(2026, 10, 4, 18, 0, 0)
  db.query(
    `INSERT INTO plans (id, user_id, token, title, mode, status, plan_path, started_at, ended_at, heartbeat_at, meta)
     VALUES (?, ?, ?, ?, ?, 'running', NULL, ?, NULL, ?, ?)`,
  ).run('rate-limit-rollout', 'user-1', 'token', 'Rate limiting rollout', 'watch', now, now, JSON.stringify({ tier: 'pro' }))
  const store = d1Of(db)
  await ensurePlanVersions(store)

  const before = await store.prepare(LATEST_PLAN_VERSION_SQL).bind('user-1').all<HostedPlanRow>()
  assert.equal(hostedProgress(before.results?.[0]?.meta), null)
  assert.equal(hostedDashboard(before.results ?? [], 'day', 'https://plan.example', now).plans[0]?.completionRatio, 0)

  await saveHostedProgress(store, 'rate-limit-rollout', {
    phaseTotal: 3,
    phaseDone: 1,
    interactionTotal: 4,
    interactionDone: 1,
    completionRatio: 36,
    completionState: 'in_progress',
  })
  const after = await store.prepare(LATEST_PLAN_VERSION_SQL).bind('user-1').all<HostedPlanRow>()
  const meta = JSON.parse(String(after.results?.[0]?.meta)) as Record<string, unknown>
  // Progress sits beside the keys already on the row.
  assert.equal(meta.tier, 'pro')
  const row = hostedDashboard(after.results ?? [], 'day', 'https://plan.example', now).plans[0]
  assert.equal(row?.completionRatio, 36)
  assert.equal(row?.completionState, 'in_progress')
  assert.equal(row?.phaseDone, 1)
  assert.equal(row?.interactionTotal, 4)

  // A write to the plan makes it used today. A backfill, which passes no time, does not.
  const later = now + 3 * 24 * 60 * 60_000
  const read = async () => {
    const rows = await store.prepare(LATEST_PLAN_VERSION_SQL).bind('user-1').all<HostedPlanRow>()
    return hostedDashboard(rows.results ?? [], 'day', 'https://plan.example', later, 'America/Los_Angeles')
  }
  const progress = hostedProgress(after.results?.[0]?.meta) ?? NO_PROGRESS
  await saveHostedProgress(store, 'rate-limit-rollout', progress)
  assert.equal((await read()).summary.plans, 0)
  assert.equal((await read()).plans[0]?.earlier, true)
  await saveHostedProgress(store, 'rate-limit-rollout', progress, later - 60_000)
  assert.equal((await read()).summary.plans, 1)
  assert.equal((await read()).summary.started, 0)

  // Saved "no progress" counts as measured, so the dashboard does not measure it again.
  await saveHostedProgress(store, 'rate-limit-rollout', NO_PROGRESS)
  const zero = await store.prepare(LATEST_PLAN_VERSION_SQL).bind('user-1').all<HostedPlanRow>()
  assert.deepEqual(hostedProgress(zero.results?.[0]?.meta), NO_PROGRESS)
  // A row with bad values is clamped or ignored.
  assert.deepEqual(hostedProgress(JSON.stringify({ completionState: 'complete', completionRatio: 400, phaseDone: -2 })), {
    ...NO_PROGRESS,
    completionState: 'complete',
    completionRatio: 100,
    phaseDone: 0,
  })
  assert.equal(hostedProgress(JSON.stringify({ completionState: 'nope', completionRatio: 10 })), null)
})

test('serving an existing plan opens it again', () => {
  const db = new Database(':memory:')
  const sql = sqlOf(db)
  initPlan(sql, { token: 'plan-token', title: 'Demo', mode: 'watch', tier: 'free', source: '# Draft\n' })
  putSource(sql, { markdown: '# Demo\n', revision: 0 })
  closePlan(sql)
  const again = initPlan(sql, { token: 'plan-token', title: 'Cloud showcase', mode: 'watch', tier: 'pro', source: '# Cloud showcase\n' })
  const view = planView(sql)
  assert.equal(again.revision, 1)
  assert.equal(view.closed, false)
  assert.equal(view.title, 'Cloud showcase')
  assert.equal(view.mode, 'watch')
  assert.equal(view.tier, 'pro')
  assert.equal(view.source, '# Demo\n')
  assert.throws(
    () => initPlan(sql, { token: 'other-token', title: 'Cloud showcase', mode: 'watch', tier: 'pro', source: '# Cloud showcase\n' }),
    /already hosted/,
  )
})

test('an unchanged upload keeps the revision, and a change tells pages the new one', () => {
  const db = new Database(':memory:')
  const sql = sqlOf(db)
  initPlan(sql, { token: 'plan-token', title: 'Demo', mode: 'watch', tier: 'free', source: '# Demo\n' })
  const same = putSource(sql, { markdown: '# Demo\n', revision: 0 })
  assert.equal(same.revision, 0)
  assert.deepEqual(same.outbound, [])
  const changed = putSource(sql, { markdown: '# Demo v2\n', revision: 0 })
  assert.equal(changed.revision, 1)
  assert.equal((changed.outbound[0]?.data as { revision?: number }).revision, 1)
})

test('an execution start or stop sends the moved revision to pages', async () => {
  const db = new Database(':memory:')
  const sql = sqlOf(db)
  initPlan(sql, { token: 'plan-token', title: 'Demo', mode: 'watch', tier: 'free', source: '# Demo\n' })
  const started = putExecution(sql, { active: true })
  assert.equal((started.outbound[0]?.data as { revision?: number }).revision, 1)
  assert.equal((await liveExecution(sql)).revision, 1)
  putExecution(sql, { active: false })
  assert.equal((await liveExecution(sql)).revision, 2)
})

test('addressing marks a comment in progress, and address resolves it', () => {
  const db = new Database(':memory:')
  const sql = sqlOf(db)
  initPlan(sql, { token: 'plan-token', title: 'Demo', mode: 'comment', tier: 'free', source: '# Demo\n' })
  const created = submitComment(sql, { partId: 'markdown:0', text: 'Seen?' }).body as { comment: { id: string } }
  const working = markCommentAddressing(sql, created.comment.id).body as { comment: { addressingAt: number | null; addressedAt: number | null } }
  assert.equal(typeof working.comment.addressingAt, 'number')
  assert.equal(working.comment.addressedAt, null)
  const done = addressComment(sql, created.comment.id, {}).body as { comment: { addressingAt: number | null; addressedAt: number | null } }
  assert.equal(done.comment.addressingAt, null)
  assert.equal(typeof done.comment.addressedAt, 'number')
})

test('a plan room that was never registered reports not hosted instead of a SQL error', () => {
  const db = new Database(':memory:')
  const sql = sqlOf(db)
  assert.equal(planHosted(sql), false)
  touchPlan(sql)
  initPlan(sql, { token: 'plan-token', title: 'Demo', mode: 'watch', tier: 'free', source: '# Demo\n' })
  assert.equal(planHosted(sql), true)
})

test('tier caps and viewer access', () => {
  assert.equal(agentSlotsFull('free', 1, false), true)
  assert.equal(agentSlotsFull('free', 1, true), false)
  assert.equal(agentSlotsFull('pro', 9, false), false)
  assert.equal(agentSlotsFull('pro', 10, false), true)
  assert.equal(allows('viewer', 'register'), false)
  assert.equal(allows('viewer', 'submit'), true)
  assert.equal(allows('account', 'register'), true)
  assert.equal(allows('plan', 'upload'), true)
  assert.equal(allows(null, 'read'), false)
})

test('plan room execution read includes the expected workflow and the run state', async () => {
  const db = new Database(':memory:')
  const sql = sqlOf(db)
  const source = readFileSync(fileURLToPath(new URL('../examples/rate-limit.plan.md', import.meta.url)), 'utf8')
  initPlan(sql, { token: 'plan-token', title: 'Demo', mode: 'watch', tier: 'free', source })
  const idle = await executionView(sql)
  assert.equal(idle.active, false)
  assert.ok(idle.planned && idle.planned.nodes.length > 0)
  putExecution(sql, { active: true, step: 'Build' })
  const running = await executionView(sql)
  assert.equal(running.active, true)
  assert.equal(running.step, 'Build')
  assert.ok(running.planned)
})

test('the hosted dashboard leaves out plans deleted from it', () => {
  const now = Date.UTC(2026, 9, 30, 18, 0, 0)
  const row = (id: string, meta: string) => ({
    id,
    title: id,
    mode: 'watch',
    ended_at: null,
    started_at: now - 60_000,
    version_seq: null,
    version_title: null,
    version_at: null,
    meta,
  })
  const payload = hostedDashboard(
    [row('kept1234', '{}'), row('gone1234', JSON.stringify({ deletedAt: now - 1000 }))],
    'day',
    'https://plans.example',
    now,
  )
  assert.deepEqual(payload.plans.map((plan) => plan.id), ['kept1234'])
  assert.equal(payload.summary.plans, 1)
})

test('the dashboard query reads only this account’s versions, through the index', async () => {
  const db = new Database(':memory:')
  db.exec(`CREATE TABLE plans (
    id TEXT PRIMARY KEY, user_id TEXT, token TEXT, title TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL,
    plan_path TEXT, started_at INTEGER NOT NULL, ended_at INTEGER, heartbeat_at INTEGER NOT NULL, meta TEXT NOT NULL
  )`)
  db.exec('CREATE INDEX plans_user_idx ON plans (user_id)')
  const store = d1Of(db)
  await ensurePlanVersions(store)
  const now = Date.UTC(2026, 11, 15, 12, 0, 0)
  const insert = db.query(
    `INSERT INTO plans (id, user_id, token, title, mode, status, plan_path, started_at, ended_at, heartbeat_at, meta)
     VALUES (?, ?, 'token', ?, 'watch', 'running', NULL, ?, NULL, ?, '{}')`,
  )
  insert.run('mine-old', 'user-1', 'Old', now, now)
  insert.run('mine-new', 'user-1', 'New', now + 1, now + 1)
  insert.run('mine-empty', 'user-1', 'Empty', now + 2, now + 2)
  insert.run('theirs', 'user-2', 'Theirs', now, now)
  for (const [planId, userId, count] of [['mine-old', 'user-1', 3], ['mine-new', 'user-1', 1], ['theirs', 'user-2', 5]] as const) {
    for (let index = 1; index <= count; index += 1) {
      await publishPlanVersion(store, { planId, userId, title: `${planId} v${index}`, source: `# ${planId} ${index}\n`, now: now + index })
    }
  }

  const listed = await store.prepare(LATEST_PLAN_VERSION_SQL).bind('user-1').all<HostedPlanRow>()
  assert.deepEqual(
    (listed.results ?? []).map((row) => [row.id, row.version_seq ?? null, row.version_title ?? null]),
    [
      ['mine-empty', null, null],
      ['mine-new', 1, 'mine-new v1'],
      ['mine-old', 3, 'mine-old v3'],
    ],
  )

  // D1 bills every scanned row. This query polls every few seconds, so it must never scan plan_versions.
  // The read for the device's copy is the same query with the saved steps.
  for (const query of [LATEST_PLAN_VERSION_SQL, PLAN_STEPS_SQL]) {
    const plan = db.query(`EXPLAIN QUERY PLAN ${query}`).all('user-1') as { detail: string }[]
    assert.ok(plan.every((step) => !/^SCAN plan_versions\b/.test(step.detail)), plan.map((step) => step.detail).join('\n'))
  }
})

test('a failed dashboard backfill is saved on the row and skipped for an hour', async () => {
  const db = new Database(':memory:')
  db.exec(`CREATE TABLE plans (id TEXT PRIMARY KEY, user_id TEXT, meta TEXT NOT NULL DEFAULT '{}')`)
  db.query(`INSERT INTO plans (id, user_id, meta) VALUES ('gone', 'user-1', ?)`).run(JSON.stringify({ tier: 'pro' }))
  const store = d1Of(db)
  const now = Date.UTC(2026, 11, 16, 0, 0, 0)

  assert.equal(backfillDue('{}', 'versionBackfillFailedAt', now), true)
  const meta = await saveBackfillFailure(store, 'gone', 'versionBackfillFailedAt', now)
  const saved = JSON.parse(String(meta)) as Record<string, unknown>
  assert.equal(saved.tier, 'pro')
  assert.equal(saved.versionBackfillFailedAt, now)

  assert.equal(backfillDue(meta, 'versionBackfillFailedAt', now + 1000), false)
  // Each kind of backfill keeps its own failure.
  assert.equal(backfillDue(meta, 'progressBackfillFailedAt', now + 1000), true)
  assert.equal(backfillDue(meta, 'versionBackfillFailedAt', now + BACKFILL_RETRY_MS), true)
})
