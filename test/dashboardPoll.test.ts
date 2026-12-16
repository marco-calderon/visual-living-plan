import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DASHBOARD_POLL_MS, dashboardPollInterval } from '../src/dashboardPoll.ts'

test('the hosted dashboard refreshes every 30 s, only while focused and online', () => {
  assert.equal(DASHBOARD_POLL_MS, 30_000)
  assert.equal(dashboardPollInterval({ online: true, focused: true }), 30_000)
  assert.equal(dashboardPollInterval({ online: true, focused: false }), false)
  assert.equal(dashboardPollInterval({ online: false, focused: true }), false)
})
