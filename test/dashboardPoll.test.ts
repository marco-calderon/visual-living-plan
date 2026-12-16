import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DASHBOARD_IDLE_MS, DASHBOARD_POLL_MS, dashboardActive, dashboardPollInterval, refreshOnReturn } from '../src/dashboardPoll.ts'

test('the hosted dashboard refreshes once a minute, only while in use and online', () => {
  assert.equal(DASHBOARD_POLL_MS, 60_000)
  assert.equal(dashboardPollInterval({ online: true, active: true }), 60_000)
  assert.equal(dashboardPollInterval({ online: true, active: false }), false)
  assert.equal(dashboardPollInterval({ online: false, active: true }), false)
})

test('a focused dashboard left untouched counts as away', () => {
  const now = 10_000_000
  assert.equal(dashboardActive({ focused: true, lastActivityAt: now - 1000, now }), true)
  assert.equal(dashboardActive({ focused: false, lastActivityAt: now, now }), false)
  assert.equal(dashboardActive({ focused: true, lastActivityAt: now - DASHBOARD_IDLE_MS, now }), false)
})

test('coming back reads again only once the rows are a minute old', () => {
  assert.equal(refreshOnReturn(1000, 1000 + DASHBOARD_POLL_MS - 1), false)
  assert.equal(refreshOnReturn(1000, 1000 + DASHBOARD_POLL_MS), true)
})
