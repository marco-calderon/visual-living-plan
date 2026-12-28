import assert from 'node:assert/strict'
import { test } from 'node:test'
import { holdView, layoutBoard, leastZoom, MARGIN, viewOf, widestBoard, zoomBy } from '../client/progress/boardLayout.ts'
import { CARD, layoutDiagram } from '../client/progress/diagramLayout.ts'
import { currentStep, forwardLinks, nowText, stepColumns } from '../client/progress/stepLine.ts'
import { progressPayload, progressPlan } from '../e2e/fixtures/progressPlans.ts'
import { groupPlans, listPlans, planReader } from '../src/dashboardFormat.ts'
import type { ProgressPlan } from '../src/planSteps.ts'

const plans = progressPayload().plans
const plan = (id: string) => plans.find((entry) => entry.id === id)!
const labels = (entry: ProgressPlan) => stepColumns(entry.steps!).map((column) => column.map((step) => step.label))
const reader = planReader(Date.now())
const groups = groupPlans(listPlans(plans, 'all', reader), reader)

test('steps that run side by side share a column, and links back are not followed', () => {
  assert.deepEqual(labels(plan('pantry')), [
    ['Audit the tags in use'],
    ['Choose the tag names'],
    ['Migrate old recipes', 'Update the search'],
    ['Release to everyone'],
  ])
  assert.equal(stepColumns(plan('photos').steps!).length, 5)
  assert.deepEqual(forwardLinks(plan('photos').steps!).get('s2'), ['s3'])
  assert.deepEqual(forwardLinks(plan('watering').steps!).get('s3'), ['s4'])
})

test('a step with no link comes last, and a circle of steps still has every step once', () => {
  const loose = progressPlan('loose', 'Loose', null, 0, [['A', '', 'done'], ['B', '', 'pending'], ['C', '', 'pending']], { links: [[0, 2]] })
  assert.deepEqual(labels(loose), [['A'], ['C'], ['B']])
  const circle = progressPlan('circle', 'Circle', null, 0, [['A', '', 'done'], ['B', '', 'pending'], ['C', '', 'pending']], { links: [[0, 1], [1, 2], [2, 0]] })
  assert.deepEqual(labels(circle), [['A'], ['B'], ['C']])
  assert.deepEqual(stepColumns({ nodes: [], links: [] }), [])
})

test('the line says where the plan is', () => {
  const text = (id: string) => nowText(plan(id), plan(id).steps!)
  assert.deepEqual(text('trail'), { lead: 'Now', step: 'Build the download manager' })
  assert.deepEqual(text('pantry'), { lead: 'Waiting for you', step: 'Choose the tag names' })
  assert.deepEqual(text('party'), { lead: 'Next', step: 'Book the hall' })
  assert.deepEqual(text('compost'), { lead: 'Stopped at', step: 'Buy new timber' })
  assert.deepEqual(text('podcast'), { lead: 'All steps are done' })
  // A closed plan waits for nobody.
  assert.equal(currentStep(plan('pantry').steps!, false)?.label, 'Choose the tag names')
  assert.equal(nowText({ ...plan('pantry'), status: 'interrupted' }, plan('pantry').steps!).lead, 'Stopped at')
})

test('no two cards of a diagram overlap, and its size holds every card and line', () => {
  for (const entry of plans) {
    const diagram = layoutDiagram(entry.steps!)
    assert.equal(diagram.steps.length, entry.steps!.nodes.length)
    diagram.steps.forEach((a, index) => {
      assert.ok(a.x >= 0 && a.y >= 0 && a.x + CARD.width <= diagram.width + 0.5 && a.y + CARD.height <= diagram.height + 0.5, entry.title)
      for (const b of diagram.steps.slice(index + 1)) {
        assert.ok(Math.abs(a.x - b.x) >= CARD.width || Math.abs(a.y - b.y) >= CARD.height, `${entry.title}: ${a.step.label} is over ${b.step.label}`)
      }
    })
    for (const point of diagram.links.flatMap((link) => link.route?.points ?? [])) {
      assert.ok(point.x >= -0.5 && point.y >= -0.5 && point.x <= diagram.width + 0.5 && point.y <= diagram.height + 0.5, entry.title)
    }
  }
  assert.deepEqual(layoutDiagram({ nodes: [], links: [] }), { width: 0, height: 0, steps: [], links: [] })
})

test('a new status keeps every card in its place', () => {
  const before = plan('pantry').steps!
  const after = { ...before, nodes: before.nodes.map((step) => ({ ...step, status: 'done' as const })) }
  const places = (steps: typeof before) => layoutDiagram(steps).steps.map(({ x, y }) => [x, y])
  assert.deepEqual(places(after), places(before))
  assert.ok(layoutDiagram(after).steps.every(({ step }) => step.status === 'done'))
})

test('the projects on the canvas do not overlap, and the board is as large as they are', () => {
  for (const columns of [1, 2, 4]) {
    const board = layoutBoard(groups, columns)
    assert.deepEqual(board.frames.map((frame) => frame.name), groups.map((group) => group.name))
    board.frames.forEach((a, index) => {
      assert.ok(a.x + a.width <= board.width && a.y + a.height <= board.height)
      for (const b of board.frames.slice(index + 1)) {
        assert.ok(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${a.name} is over ${b.name}`)
      }
    })
  }
})

for (const [name, stage] of [['desktop', { width: 1280, height: 840 }], ['phone', { width: 390, height: 784 }]] as const) {
  test(`${name}: the canvas ends where its content ends`, () => {
    const board = name === 'phone' ? layoutBoard(groups, 1) : widestBoard(groups, stage)
    const zoom = 1
    const far = 1e6
    const topLeft = holdView({ x: far, y: far, zoom }, board, stage)
    assert.deepEqual([topLeft.x, topLeft.y], [MARGIN.side, MARGIN.top])
    const bottomRight = holdView({ x: -far, y: -far, zoom }, board, stage)
    assert.equal(bottomRight.x + board.width, stage.width - MARGIN.side)
    assert.equal(bottomRight.y + board.height, stage.height - MARGIN.bottom)

    // Zooming out stops when everything is in view, and content that fits does not move.
    let view = topLeft
    for (let count = 0; count < 40; count += 1) view = zoomBy(view, 0.7, board, stage)
    assert.equal(view.zoom, leastZoom(board, stage))
    assert.ok(board.width * view.zoom <= stage.width - MARGIN.side * 2 + 0.5)
    assert.ok(board.height * view.zoom <= stage.height - MARGIN.top - MARGIN.bottom + 0.5)
    assert.deepEqual(holdView({ ...view, x: -far, y: far }, board, stage), view)

    for (const frame of board.frames) {
      const at = viewOf(frame, board, stage, 0.6)
      assert.deepEqual(holdView(at, board, stage), at)
      const left = at.x + frame.x * at.zoom
      const top = at.y + frame.y * at.zoom
      assert.ok(left >= MARGIN.side - 0.5 && left < stage.width && top >= MARGIN.top - 0.5 && top < stage.height, `${frame.name} is in sight`)
    }
  })
}

test('a step that links to itself has room for the loop on both sides', () => {
  const one = progressPlan('one', 'One', null, 0, [['A', '', 'active']], { links: [[0, 0, 'retry']] })
  const diagram = layoutDiagram(one.steps!)
  assert.equal(diagram.steps[0]!.x, 28)
  assert.equal(diagram.width, CARD.width + 56)
})

test('a refresh places nothing again, also with very many plans', () => {
  const many = Array.from({ length: 700 }, (_, index) => ({
    nodes: ['a', 'b'].map((id) => ({ id: `${id}${index}`, label: id, status: 'pending' as const })),
    links: [{ from: `a${index}`, to: `b${index}` }],
  }))
  const first = many.map((steps) => layoutDiagram(steps).links)
  many.forEach((steps, index) => assert.equal(layoutDiagram(steps).links, first[index]))
})
