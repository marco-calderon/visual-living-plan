import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inSubmissionOrder, withReviewNote } from '../src/commentOrder.ts'

const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id)

// The device copy hands rows back sorted by their random id, not by when they were sent.
const byRandomId = [
  { id: 'cmt_A9x', createdAt: 300 },
  { id: 'cmt_Kp2', createdAt: 100 },
  { id: 'cmt_q7Z', createdAt: 200 },
]

test('comments come back oldest first whatever order a source hands them in', () => {
  assert.deepEqual(ids(inSubmissionOrder(byRandomId)), ['cmt_Kp2', 'cmt_q7Z', 'cmt_A9x'])
})

test('comments sent at the same time keep their order, and a comment with no time counts as the oldest', () => {
  const rows = [
    { id: 'first', createdAt: 50 },
    { id: 'untimed' },
    { id: 'second', createdAt: 50 },
    { id: 'broken', createdAt: Number.NaN },
  ]
  assert.deepEqual(ids(inSubmissionOrder(rows)), ['untimed', 'broken', 'first', 'second'])
})

test('comments waiting to be sent go last in the order they were written, whatever the device clock says', () => {
  const rows = [
    { id: 'pending:b', createdAt: 20 },
    { id: 'cmt_2', createdAt: 200 },
    { id: 'pending:a', createdAt: 10 },
    { id: 'cmt_1', createdAt: 100 },
  ]
  assert.deepEqual(ids(inSubmissionOrder(rows)), ['cmt_1', 'cmt_2', 'pending:a', 'pending:b'])
})

test('ordering copies the list and leaves the given one as it was', () => {
  const rows = byRandomId.slice()
  inSubmissionOrder(rows)
  assert.deepEqual(rows, byRandomId)
})

test('a review note sits below the newest comment it was sent with', () => {
  const messages = [{ id: 'earlier' }, { id: 'carried-1' }, { id: 'carried-2' }, { id: 'later' }]
  const placed = withReviewNote(messages, { id: 'review-note' }, ['carried-1', 'carried-2'])
  assert.deepEqual(ids(placed), ['earlier', 'carried-1', 'carried-2', 'review-note', 'later'])
})

test('a review note with none of its comments listed goes last', () => {
  const messages = [{ id: 'one' }, { id: 'two' }]
  assert.deepEqual(ids(withReviewNote(messages, { id: 'review-note' }, [])), ['one', 'two', 'review-note'])
  assert.deepEqual(ids(withReviewNote(messages, { id: 'review-note' }, ['gone'])), ['one', 'two', 'review-note'])
  assert.deepEqual(ids(withReviewNote([], { id: 'review-note' }, ['gone'])), ['review-note'])
})
