import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clampPaneWidth, DEFAULT_PANE_WIDTH, paneRoom, parsePanePreference, sheetRest } from '../client/messagesPane.ts'

test('a saved pane is read back, and anything else falls back to a closed pane on the right', () => {
  assert.deepEqual(parsePanePreference('{"open":true,"side":"left","width":420}'), { open: true, side: 'left', width: 420 })
  const fallback = { open: false, side: 'right', width: DEFAULT_PANE_WIDTH }
  for (const raw of [null, '', 'null', '[]', 'not json', '{"open":"yes","side":"top","width":"wide"}']) {
    assert.deepEqual(parsePanePreference(raw), fallback, String(raw))
  }
})

test('the plan keeps at least 400px, and the pane at least 300px', () => {
  assert.equal(clampPaneWidth(900, 1440), 560)
  assert.equal(clampPaneWidth(500, 820), 420)
  assert.equal(clampPaneWidth(100, 1440), 300)
  assert.equal(clampPaneWidth(500, 600), 300)
})

test('the room says whether the contents still fit beside the column', () => {
  assert.equal(paneRoom(560), 'compact')
  assert.equal(paneRoom(987), 'narrow')
  assert.equal(paneRoom(988), 'default')
  assert.equal(paneRoom(1387), 'default')
  assert.equal(paneRoom(1388), 'wide')
})

test('a dragged sheet rests at the nearest height, and a flick goes on in its direction', () => {
  assert.equal(sheetRest(0.55, 0, 'half'), 'half')
  assert.equal(sheetRest(0.75, 0, 'half'), 'full')
  assert.equal(sheetRest(0.2, 0, 'half'), 'closed')
  assert.equal(sheetRest(0.55, -20, 'half'), 'full')
  assert.equal(sheetRest(0.45, 20, 'half'), 'closed')
  assert.equal(sheetRest(0.7, 20, 'full'), 'half')
})
