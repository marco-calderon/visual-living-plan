import assert from 'node:assert/strict'
import { Database } from 'bun:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { getMigrations } from 'better-auth/db/migration'
import { createAuth, type AuthEnv } from '../src/host/auth.ts'

const migrations = new URL('../src/migrations/', import.meta.url)

/** D1 over bun:sqlite with the Worker's migrations applied. `queries` lists what ran. */
function migratedD1(): { env: AuthEnv; queries: string[] } {
  const sqlite = new Database(':memory:')
  for (const file of readdirSync(migrations).sort()) sqlite.exec(readFileSync(new URL(file, migrations), 'utf8'))
  const queries: string[] = []
  const statement = (sql: string, values: unknown[] = []) => {
    const all = async () => {
      queries.push(sql)
      return { success: true, results: sqlite.prepare(sql).all(...(values as never[])), meta: { changes: 0, last_row_id: 0 } }
    }
    return { bind: (...next: unknown[]) => statement(sql, next), all, run: all, first: async () => (await all()).results[0] ?? null }
  }
  const db = {
    prepare: (sql: string) => statement(sql),
    batch: (list: Array<ReturnType<typeof statement>>) => Promise.all(list.map((item) => item.all())),
    exec: async () => ({ count: 0, duration: 0 }),
  }
  return { env: { DB: db as unknown as D1Database, BETTER_AUTH_SECRET: 'local-dev-secret-at-least-32-characters' }, queries }
}

const origin = 'https://plan.logspace.qzz.io'

test('a request does not read the structure of the tables', async () => {
  const { env, queries } = migratedD1()
  const response = await createAuth(env, origin).handler(
    new Request(`${origin}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ email: 'nobody@example.com', password: 'not-a-real-password' }),
    }),
  )
  assert.equal(response.status, 401)
  assert.ok(queries.length > 0, 'sign-in looks the user up')
  assert.deepEqual(queries.filter((sql) => /sqlite_master|pragma/i.test(sql)), [])
})

test('the migrations have every table and column Better Auth needs', async () => {
  const { env } = migratedD1()
  const { toBeCreated, toBeAdded } = await getMigrations(createAuth(env, origin).options)
  const missing = [...toBeCreated, ...toBeAdded].map(({ table, fields }) => `${table}: ${Object.keys(fields).join(', ')}`)
  assert.deepEqual(missing, [])
})
