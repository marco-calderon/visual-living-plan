import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Database } from 'bun:sqlite'
import { hostedProject } from '../src/host/hostedDashboard.ts'
import { createHostApp, type HostEnv } from '../src/host/app.ts'
import { ensurePlanVersions, readPlanVersion } from '../src/host/planVersions.ts'

const BASE = 'https://living-plan.example'
const PLAN = 'abcdefgh12345678'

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
            const { changes } = statement.run(...(values as never[]))
            return { success: true, meta: { changes } }
          },
          async all<T>() {
            return { results: statement.all(...(values as never[])) as T[] }
          },
        }
      }
      return { ...run(), bind: (...values: unknown[]) => run(...values) }
    },
    async batch(statements: Array<{ run: () => Promise<unknown> }>) {
      return Promise.all(statements.map((statement) => statement.run()))
    },
  } as unknown as D1Database
}

async function fixture() {
  const sqlite = new Database(':memory:')
  sqlite.exec(`CREATE TABLE plans (id TEXT PRIMARY KEY, user_id TEXT, token TEXT, title TEXT, mode TEXT, status TEXT, meta TEXT, started_at INTEGER, ended_at INTEGER)`)
  sqlite.exec(`CREATE TABLE user (id TEXT PRIMARY KEY, tier TEXT, email TEXT, name TEXT)`)
  sqlite.exec(`CREATE TABLE session (token TEXT, userId TEXT, expiresAt TEXT)`)
  sqlite.exec(`INSERT INTO plans (id, user_id, title, mode, status, meta) VALUES ('${PLAN}', 'owner', 'Old title', 'watch', 'running', '{}')`)
  sqlite.exec(`INSERT INTO user (id, tier) VALUES ('owner', 'free')`)
  const db = d1Of(sqlite)
  await ensurePlanVersions(db)
  const calls: Array<{ path: string; actor: string | null; body: string }> = []
  const env: HostEnv = {
    DB: db,
    PLANS: {
      idFromName: () => 'id',
      get: () => ({
        fetch: async (request: Request) => {
          const body = request.method === 'PUT' ? await request.text() : ''
          calls.push({ path: new URL(request.url).pathname, actor: request.headers.get('x-living-plan-actor'), body })
          if (new URL(request.url).pathname === '/api/plan-mdx/source') return Response.json({ revision: 2 })
          return Response.json({})
        },
      }),
    },
    BETTER_AUTH_SECRET: 'local-dev-secret-at-least-32-characters',
  }
  return { env, db, calls }
}

function authAs(userId: string | null) {
  const session = userId ? { user: { id: userId, email: `${userId}@example.com` }, session: { token: 't' } } : null
  return () => ({ api: { getSession: async () => session } }) as never
}

const source = '---\ntitle: Edited on the page\n---\n# Plan\n\nNew text.\n'

function put(body: unknown): Request {
  return new Request(`${BASE}/plans/${PLAN}/api/plan-mdx/source`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

test('the owner publishes a page edit: the plan object takes it and a version is saved', async () => {
  const { env, db, calls } = await fixture()
  const app = createHostApp(env, { auth: authAs('owner') })
  const response = await app.fetch(put({ base: '# Plan\n', source }))
  assert.equal(response.status, 200)
  const edit = calls.find((call) => call.path === '/api/plan-mdx/source')
  assert.equal(edit?.actor, 'account')
  assert.deepEqual(JSON.parse(edit?.body ?? '{}'), { base: '# Plan\n', source, title: 'Edited on the page' })
  const version = await readPlanVersion(db, PLAN, 'latest')
  assert.equal(version?.source, source)
  assert.equal(version?.title, 'Edited on the page')
})

test('a page edit saves the project the plan names, and a move on the dashboard outlives it', async () => {
  const { env, db } = await fixture()
  await db.prepare('ALTER TABLE plans ADD COLUMN heartbeat_at INTEGER').bind().run()
  const app = createHostApp(env, { auth: authAs('owner') })
  const project = async () => hostedProject((await db.prepare('SELECT meta FROM plans WHERE id = ?').bind(PLAN).first<{ meta: string }>())?.meta)
  const edit = (name: string) => app.fetch(put({ base: '# Plan\n', source: `---\ntitle: Seeds\n${name && `project: ${name}\n`}---\n# Plan\n` }))
  const move = (host: typeof app, body: unknown, id = PLAN) =>
    host.fetch(
      new Request(`https://plan.example/api/account/plans/${id}/project`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    )

  assert.equal((await edit('Community garden')).status, 200)
  assert.equal(await project(), 'Community garden')

  assert.equal((await move(createHostApp(env, { auth: authAs(null) }), { project: 'Taken' })).status, 401)
  assert.equal((await move(createHostApp(env, { auth: authAs('someone-else') }), { project: 'Taken' })).status, 404)
  assert.equal((await move(app, { project: 7 })).status, 400)
  assert.equal((await move(app, { project: 'Trail guide' }, 'no-such-plan-00')).status, 404)
  assert.equal(await project(), 'Community garden')

  assert.deepEqual(await (await move(app, { project: ' Trail  guide ' })).json(), { ok: true, project: 'Trail guide' })
  assert.equal((await edit('Greenhouse')).status, 200)
  assert.equal(await project(), 'Trail guide')
  assert.deepEqual(await (await move(app, { project: null })).json(), { ok: true, project: null })
  assert.equal((await edit('Greenhouse')).status, 200)
  assert.equal(await project(), null)
})

test('an account renames, merges, and removes its projects, and keeps the renames beside its settings', async () => {
  const { env, db } = await fixture()
  await db.prepare('ALTER TABLE plans ADD COLUMN heartbeat_at INTEGER').bind().run()
  const add = (id: string, user: string, meta: unknown) =>
    db.prepare(`INSERT INTO plans (id, user_id, title, mode, status, meta, started_at) VALUES (?, ?, 'Plan', 'watch', 'running', ?, 1)`).bind(id, user, JSON.stringify(meta)).run()
  await add('garden-plan-0001', 'owner', { project: 'Community garden', phases: 3 })
  await add('trail-plan-00001', 'owner', { project: 'trail', projectChoice: 'Trail guide' })
  await add('gone-plan-000001', 'owner', { project: 'Old shed', deletedAt: 1 })
  await add('bobs-plan-000001', 'bob', { project: 'Community garden' })
  const app = createHostApp(env, { auth: authAs('owner') })
  const call = (path: string, body?: unknown, host = app) =>
    host.fetch(
      new Request(`${BASE}/api/account/${path}`, body === undefined ? {} : { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    )
  const list = async () => {
    const found = (await (await call('projects')).json()) as { projects: Array<{ name: string; plans: number }>; loose: number }
    return [...found.projects.map((project) => [project.name, project.plans]), found.loose]
  }
  const edit = (name: string) => app.fetch(put({ base: '# Plan\n', source: `---\ntitle: Seeds\nproject: ${name}\n---\n# Plan\n` }))
  const meta = async (id: string) => JSON.parse((await db.prepare('SELECT meta FROM plans WHERE id = ?').bind(id).first<{ meta: string }>())?.meta ?? '{}')

  const signedOut = createHostApp(env, { auth: authAs(null) })
  assert.equal((await call('projects', undefined, signedOut)).status, 401)
  assert.equal((await call('projects', { project: 'Trail guide', name: null }, signedOut)).status, 401)
  assert.deepEqual(await list(), [['Community garden', 1], ['Trail guide', 1], 1])

  assert.equal((await call('projects', { project: 'Trail guide', name: '' })).status, 400)
  assert.equal((await call('projects', { project: 'Old shed', name: 'New shed' })).status, 404)
  assert.deepEqual(await (await call('projects', { project: 'community GARDEN', name: 'Greenhouse' })).json(), { ok: true, name: 'Greenhouse', plans: 1 })
  assert.equal((await meta('garden-plan-0001')).phases, 3)
  assert.equal(hostedProject(JSON.stringify(await meta('bobs-plan-000001'))), 'Community garden')

  // Saving settings leaves the renames, and a later plan with the old name follows them.
  const settings = await call('settings', { pageWidth: 'wide' })
  assert.equal(settings.status, 200, await settings.clone().text())
  assert.equal((await edit('Community garden')).status, 200)
  assert.deepEqual(await list(), [['Greenhouse', 2], ['Trail guide', 1], 0])

  const taken = await call('projects', { project: 'Greenhouse', name: 'trail guide' })
  assert.equal(taken.status, 409)
  assert.equal(((await taken.json()) as { name: string }).name, 'Trail guide')
  assert.equal((await call('projects', { project: 'Greenhouse', name: 'trail guide', merge: true })).status, 200)
  assert.deepEqual(await list(), [['Trail guide', 3], 0])

  // Moving a plan to the old name ends its rename.
  assert.equal((await call(`plans/${PLAN}/project`, { project: 'Community garden' })).status, 200)
  const saved = JSON.parse((await db.prepare(`SELECT meta FROM user_settings WHERE user_id = 'owner'`).bind().first<{ meta: string }>())?.meta ?? '{}')
  assert.deepEqual(saved.projectRenames, { greenhouse: 'Trail guide' })
  assert.equal(saved.pageWidth, 'wide')

  assert.deepEqual(await (await call('projects', { project: 'Trail guide', name: null })).json(), { ok: true, name: null, plans: 2 })
  assert.deepEqual(await list(), [['Community garden', 1], 2])

  // A project made here stays without a plan, beside the renames and the settings.
  const create = (name: unknown, host = app) =>
    host.fetch(new Request(`${BASE}/api/account/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }))
  assert.equal((await create('Winter market', signedOut)).status, 401)
  assert.equal((await create('No project')).status, 400)
  const inUse = await create('community garden')
  assert.deepEqual([inUse.status, ((await inUse.json()) as { name: string }).name], [409, 'Community garden'])
  const made = await create(' Winter  market ')
  assert.deepEqual([made.status, await made.json()], [201, { ok: true, name: 'Winter market' }])
  assert.deepEqual(await list(), [['Community garden', 1], ['Winter market', 0], 2])
  const dashboard = (await (await app.fetch(new Request(`${BASE}/api/account/dashboard?period=day`))).json()) as { projects: Array<{ name: string; plans: number; created: boolean }> }
  assert.deepEqual(dashboard.projects.map((project) => [project.name, project.plans, project.created]), [['Community garden', 1, false], ['Winter market', 0, true]])

  // Several plans move together. Only the account's own plans that are not deleted do.
  assert.equal((await call('projects/plans', { plans: [PLAN], project: null }, signedOut)).status, 401)
  assert.equal((await call('projects/plans', { plans: [], project: null })).status, 400)
  assert.equal((await call('projects/plans', { plans: ['bobs-plan-000001', 'gone-plan-000001'], project: 'Winter market' })).status, 404)
  const moved = (await (await call('projects/plans', { plans: [PLAN, 'garden-plan-0001', 'bobs-plan-000001', 'gone-plan-000001'], project: 'winter MARKET' })).json()) as { project: string; plans: string[] }
  assert.deepEqual([moved.project, moved.plans.sort()], ['winter MARKET', [PLAN, 'garden-plan-0001'].sort()])
  assert.equal(hostedProject(JSON.stringify(await meta('bobs-plan-000001'))), 'Community garden')
  assert.equal((await meta('gone-plan-000001')).projectChoice, undefined)
  assert.equal((await call('projects/plans', { plans: [PLAN, 'garden-plan-0001'], project: null })).status, 200)
  assert.deepEqual(await list(), [['Winter market', 0], 3])
  assert.equal((await call('projects', { project: 'Winter market', name: 'Spring market' })).status, 200)
  assert.deepEqual(await list(), [['Spring market', 0], 3])
  assert.equal((await call('projects', { project: 'Spring market', name: null })).status, 200)
  assert.deepEqual(await list(), [3])

  // A look is kept beside the names. A rename keeps it or brings a new one, a merge keeps the other's, and a removal drops it.
  const looks = async () => JSON.parse((await db.prepare(`SELECT meta FROM user_settings WHERE user_id = 'owner'`).bind().first<{ meta: string }>())?.meta ?? '{}').projectLooks
  const post = (body: unknown) => app.fetch(new Request(`${BASE}/api/account/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }))
  const [tent, fish] = [{ color: 'green', icon: 'tent' }, { color: 'blue', icon: 'fish' }]
  assert.equal((await post({ name: 'Camp', look: { color: 'green', icon: 'nothing' } })).status, 400)
  assert.equal((await post({ name: 'Camp', look: tent })).status, 201)
  assert.equal((await post({ name: 'Lake' })).status, 201)
  assert.equal((await call('projects', { project: 'Lake', look: { color: '__proto__', icon: 'fish' } })).status, 400)
  assert.equal((await call('projects', { project: 'Nowhere', look: fish })).status, 404)
  assert.deepEqual(await (await call('projects', { project: 'LAKE', look: fish })).json(), { ok: true, name: 'Lake' })
  assert.deepEqual(await looks(), { camp: tent, lake: fish })
  assert.equal((await call('projects', { project: 'Camp', name: 'Base camp' })).status, 200)
  assert.deepEqual(await looks(), { lake: fish, 'base camp': tent })
  assert.equal((await call('projects', { project: 'Lake', name: 'Pond', look: tent })).status, 200)
  assert.equal((await call('projects', { project: 'Pond', look: fish })).status, 200)
  assert.equal((await call('projects', { project: 'Base camp', name: 'Pond', merge: true })).status, 200)
  assert.deepEqual(await looks(), { pond: fish })
  assert.equal((await call('projects', { project: 'Pond', name: null })).status, 200)
  assert.deepEqual(await looks(), {})
})

test('another account and a signed-out page cannot publish an edit', async () => {
  for (const user of ['someone-else', null]) {
    const { env, calls } = await fixture()
    const app = createHostApp(env, { auth: authAs(user) })
    const response = await app.fetch(put({ base: '# Plan\n', source }))
    assert.equal(response.status, 401, String(user))
    assert.equal(calls.length, 0)
  }
})

test('the plan bearer cannot publish a page edit', async () => {
  const { env, calls } = await fixture()
  const app = createHostApp(env, { auth: authAs(null) })
  const request = put({ base: '# Plan\n', source })
  request.headers.set('authorization', 'Bearer plan-token')
  const response = await app.fetch(request)
  assert.equal(response.status, 401)
  assert.equal(calls.length, 0)
})
