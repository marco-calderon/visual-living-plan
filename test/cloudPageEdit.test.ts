import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Database } from 'bun:sqlite'
import { allows } from '../src/host/access.ts'
import { editSource, initPlan, pendingEvents, planView, putExecution, putSource, StaleRevision, type PlanSql } from '../src/host/planRoom.ts'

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

function room() {
  const sql = sqlOf(new Database(':memory:'))
  initPlan(sql, { token: 'plan-token', title: 'Demo', mode: 'watch', tier: 'free', source: '# Demo\n' })
  return sql
}

test('only the owner can edit from the page; the agent uploads instead', () => {
  assert.equal(allows('account', 'edit'), true)
  assert.equal(allows('viewer', 'edit'), false)
  assert.equal(allows('plan', 'edit'), false)
  assert.equal(allows('account', 'upload'), false)
})

test('a page edit replaces the source, bumps the revision, and tells the agent with the new source', () => {
  const sql = room()
  const result = editSource(sql, { base: '# Demo\n', source: '# Demo\n\nEdited.\n' })
  assert.equal(result.revision, 1)
  assert.equal(planView(sql).source, '# Demo\n\nEdited.\n')
  assert.deepEqual(
    result.outbound.map((item) => item.event),
    ['notice', 'plan'],
  )
  const [edit] = pendingEvents(sql)
  assert.equal(edit?.event, 'edit')
  assert.equal((edit?.data as { source?: string }).source, '# Demo\n\nEdited.\n')
  assert.equal((edit?.data as { by?: string }).by, 'page')
})

test('a page edit from an old base is refused', () => {
  const sql = room()
  putSource(sql, { markdown: '# Agent\n', revision: 0 })
  assert.throws(() => editSource(sql, { base: '# Demo\n', source: '# Mine\n' }), /changed while you were editing/)
  assert.equal(planView(sql).source, '# Agent\n')
})

test('a page edit is refused while a run is live', () => {
  const sql = room()
  putExecution(sql, { active: true, step: 'x' })
  assert.throws(() => editSource(sql, { base: '# Demo\n', source: '# Mine\n' }), /execution is live/)
})

test('an agent upload that missed a page edit is refused instead of overwriting it', () => {
  const sql = room()
  editSource(sql, { base: '# Demo\n', source: '# Page\n' })
  assert.throws(
    () => putSource(sql, { markdown: '# Agent\n', revision: 0 }),
    (error: unknown) => error instanceof StaleRevision && error.pageEdit,
  )
  assert.equal(planView(sql).source, '# Page\n')
  // The agent wrote the pulled page edit into its file. Uploading that text just returns the revision.
  assert.equal(putSource(sql, { markdown: '# Page\n', revision: 0 }).revision, 1)
  // After that, a normal upload goes through.
  assert.equal(putSource(sql, { markdown: '# Agent\n', revision: 1 }).revision, 2)
})
