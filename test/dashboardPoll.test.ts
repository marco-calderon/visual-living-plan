import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DASHBOARD_IDLE_MS, dashboardActive, refreshOnReturn, RETURN_REFRESH_MS } from '../src/dashboardPoll.ts'

test('a focused page left untouched counts as away', () => {
  const now = 10_000_000
  assert.equal(dashboardActive({ focused: true, lastActivityAt: now - 1000, now }), true)
  assert.equal(dashboardActive({ focused: false, lastActivityAt: now, now }), false)
  assert.equal(dashboardActive({ focused: true, lastActivityAt: now - DASHBOARD_IDLE_MS, now }), false)
})

test('coming back reads again only once the rows are a minute old', () => {
  assert.equal(refreshOnReturn(1000, 1000 + RETURN_REFRESH_MS - 1), false)
  assert.equal(refreshOnReturn(1000, 1000 + RETURN_REFRESH_MS), true)
})
