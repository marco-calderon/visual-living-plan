import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { downLoop, downSide, railSide, routeRails, sideRoom, type RailEdge } from '../client/execution-canvas/adapters/reactFlow/downEdges.ts'
import {
  portPoint,
  routeWorkflowEdges,
  type Point,
  type RoutedEdgeInput,
  type RoutedNode,
} from '../client/execution-canvas/adapters/reactFlow/routeEdges.ts'
import { stackedView, stepToShow } from '../client/execution-canvas/adapters/reactFlow/stackedView.ts'
import { estimateWorkflowNodeSize, layoutWorkflowNodes } from '../src/layoutGraph.ts'
import type { WorkflowDirection } from '../src/workflowLayoutShared.ts'
import { parseWorkflowSource, type WorkflowSourceEdge } from '../src/workflowSource.ts'

const body = (path: string) => /```workflow\n([\s\S]*?)```/.exec(readFileSync(new URL(path, import.meta.url), 'utf8'))?.[1] ?? ''

const straight = body('../examples/rate-limit.plan.md')
const branching = 'a | Start\nb | Left\nc | Middle step with a longer name than the others have\nd | Right\ne | End\n--\na -> b\na -> c\na -> d\nb -> e\nc -> e\nd -> e'
const looping = body('../e2e/fixtures/branch-and-loop-workflow.plan.md')

function place(source: string, direction?: WorkflowDirection): { boxes: RoutedNode[]; edges: WorkflowSourceEdge[] } {
  const { nodes, edges } = parseWorkflowSource(source)
  const boxes = layoutWorkflowNodes(nodes, edges, undefined, direction).map((node) => ({
    id: node.id,
    x: node.x,
    y: node.y,
    ...estimateWorkflowNodeSize(node),
  }))
  return { boxes, edges }
}

function overlapping(boxes: RoutedNode[]): string[] {
  return boxes.flatMap((a, index) =>
    boxes
      .slice(index + 1)
      .filter((b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height)
      .map((b) => `${a.id}/${b.id}`),
  )
}

/** Cards that a square path passes through. */
function crossed(points: Point[], boxes: RoutedNode[]): string[] {
  return boxes
    .filter((box) =>
      points.slice(1).some((to, index) => {
        const from = points[index] as Point
        return (
          Math.min(from.x, to.x) < box.x + box.width - 1 &&
          Math.max(from.x, to.x) > box.x + 1 &&
          Math.min(from.y, to.y) < box.y + box.height - 1 &&
          Math.max(from.y, to.y) > box.y + 1
        )
      }),
    )
    .map((box) => box.id)
}

for (const [name, source] of [['straight', straight], ['branching', branching], ['looping', looping]] as const) {
  for (const direction of ['right', 'down'] as const) {
    test(`a ${name} workflow runs ${direction} with no steps over each other`, () => {
      const { boxes, edges } = place(source, direction)
      assert.ok(boxes.length > 4)
      assert.deepEqual(overlapping(boxes), [])
      const byId = new Map(boxes.map((box) => [box.id, box]))
      for (const edge of edges) {
        const from = byId.get(edge.from)
        const to = byId.get(edge.to)
        // The two returns of the looping workflow go against the direction.
        if (!from || !to || from === to || edge.label === 'fix' || edge.label === 'again') continue
        if (direction === 'down') assert.ok(from.y + from.height < to.y, `${edge.from} over ${edge.to}`)
        else assert.ok(from.x + from.width < to.x, `${edge.from} before ${edge.to}`)
      }
    })
  }
}

test('a straight workflow is one column when stacked, and the direction is right unless asked', () => {
  const middles = place(straight, 'down').boxes.map((box) => box.x + box.width / 2)
  assert.ok(Math.max(...middles) - Math.min(...middles) < 1)
  assert.deepEqual(place(straight).boxes, place(straight, 'right').boxes)
})

test('no connection of stacked steps passes through a card', () => {
  for (const source of [straight, branching, looping]) {
    const { boxes, edges } = place(source, 'down')
    const byId = new Map(boxes.map((box) => [box.id, box]))
    const forward: RoutedEdgeInput[] = []
    const rails: RailEdge[] = []
    edges.forEach((edge, index) => {
      const from = byId.get(edge.from)
      const to = byId.get(edge.to)
      if (!from || !to || from === to) return
      const sourceSide = downSide(edge.fromSide ?? 'right')
      const targetSide = downSide(edge.toSide ?? 'left')
      const ends = { id: `${index}`, source: edge.from, target: edge.to }
      const side = railSide(from, to, sourceSide, targetSide)
      if (side) rails.push({ ...ends, side })
      else
        forward.push({
          ...ends,
          sourceSide,
          targetSide,
          sourcePoint: portPoint(from, sourceSide, 'source'),
          targetPoint: portPoint(to, targetSide, 'target'),
        })
    })
    assert.equal(rails.length, source === looping ? 2 : 0)
    for (const route of [...routeWorkflowEdges(boxes, forward), ...routeRails(boxes, rails)]) {
      assert.deepEqual(crossed(route.points, boxes), [], route.id)
    }
  }
})

test('returns take their own rail, and a card between others leaves through the gap under its row', () => {
  const box = (id: string, x: number, y: number) => ({ id, x, y, width: 200, height: 100 })
  const boxes = [box('top', 250, 0), box('left', 0, 180), box('mid', 250, 180), box('end', 250, 360)]
  const rails = routeRails(boxes, [
    { id: 'long', source: 'end', target: 'top', side: 'left' },
    { id: 'short', source: 'mid', target: 'top', side: 'left' },
  ])
  assert.deepEqual(rails.map((route) => route.id), ['short', 'long'])
  for (const route of rails) assert.deepEqual(crossed(route.points, boxes), [], route.id)
  assert.deepEqual(rails[0]?.points[0], { x: 350, y: 280 })
  assert.deepEqual(rails[1]?.points[0], { x: 250, y: 410 })
  const railX = rails.map((route) => Math.min(...route.points.map((point) => point.x)))
  assert.ok((railX[1] ?? 0) < (railX[0] ?? 0) && (railX[0] ?? 0) < 0)
  assert.ok(Math.abs((rails[0]?.labelY ?? 0) - (rails[1]?.labelY ?? 0)) >= 20)
})

test('a repeating step loops around the left side, and the view leaves room for its label', () => {
  const card = { id: 'a', x: 0, y: 0, width: 240, height: 100 }
  const loop = downLoop(portPoint(card, 'bottom', 'source'), portPoint(card, 'top', 'target'), card.width)
  const points = [...loop.path.matchAll(/[ML] (\S+) ([^L]+)/g)].map((match) => ({ x: Number(match[1]), y: Number(match[2]) }))
  assert.equal(points.length, 6)
  assert.deepEqual(crossed(points, [card]), [])
  assert.ok(Math.min(...points.map((point) => point.x)) < 0)
  const edge = { id: 'e', source: 'a', target: 'a' }
  assert.ok(sideRoom([card], [{ ...edge, label: 'repeat' }]).left > sideRoom([card], [edge]).left)
  assert.equal(sideRoom([card], [edge]).right, 0)
})

const phone = { width: 390, height: 604 }
const onScreen = (view: { x: number; y: number; zoom: number }, box: RoutedNode) => ({
  left: view.x + box.x * view.zoom,
  right: view.x + (box.x + box.width) * view.zoom,
  top: view.y + box.y * view.zoom,
  bottom: view.y + (box.y + box.height) * view.zoom,
})

test('a long stack opens readable at the step to show, clear of the bar, and near the end fills the screen', () => {
  const { boxes } = place(straight, 'down')
  const shown = (stepId?: string) => {
    const view = stackedView({ boxes, canvas: phone, framing: 'first', stepId })
    assert.equal(view.zoom, 0.75)
    const steps = boxes.map((box) => ({ id: box.id, ...onScreen(view, box) }))
    for (const step of steps) {
      assert.ok(step.left >= 0 && step.right <= phone.width, step.id)
      // The bar covers 8 to 52 px. A step is under it, or above it.
      assert.ok(step.top >= 52 || step.bottom <= 8, `${step.id} ${step.top} ${step.bottom}`)
    }
    return steps.filter((step) => step.top >= 52 && step.bottom <= phone.height).map((step) => step.id)
  }
  assert.equal(shown()[0], 'design')
  assert.equal(shown('limits')[0], 'limits')
  const last = shown('done-when')
  assert.equal(last.at(-1), 'done-when')
  assert.ok(last.length >= 3)
})

test('the whole framing shows every step, and a short stack shows whole at once', () => {
  for (const source of [straight, branching, looping]) {
    const { boxes } = place(source, 'down')
    const view = stackedView({ boxes, canvas: phone, framing: 'whole' })
    for (const box of boxes) {
      const { left, right, top, bottom } = onScreen(view, box)
      assert.ok(left >= 23.9 && right <= 366.1 && top >= 87.9 && bottom <= 516.1, box.id)
    }
  }
  const short = place('a | One\nb | Two\n--\na -> b', 'down').boxes
  assert.deepEqual(
    stackedView({ boxes: short, canvas: phone, framing: 'first', stepId: 'b' }),
    stackedView({ boxes: short, canvas: phone, framing: 'whole' }),
  )
})

test('a row too wide to read keeps its size and centers on the step to show', () => {
  const boxes = Array.from({ length: 12 }, (_, index) => ({ id: `${index}`, x: index * 276, y: 0, width: 240, height: 90 }))
  const view = stackedView({ boxes, canvas: phone, framing: 'first', stepId: '6' })
  const step = onScreen(view, boxes[6] as RoutedNode)
  assert.ok(view.zoom >= 0.36)
  assert.ok(Math.abs((step.left + step.right) / 2 - phone.width / 2) < 1)
  const first = onScreen(stackedView({ boxes, canvas: phone, framing: 'first', stepId: '0' }), boxes[0] as RoutedNode)
  assert.ok(Math.abs(first.left - 24) < 1)
})

test('the step to show is the running one, then where a started run goes on', () => {
  const steps = (...statuses: string[]) => statuses.map((status, index) => ({ id: `${index}`, status }))
  assert.equal(stepToShow(steps('done', 'pending', 'active')), '2')
  assert.equal(stepToShow(steps('done', 'failed', 'pending')), '1')
  assert.equal(stepToShow(steps('pending', 'pending')), undefined)
  assert.equal(stepToShow(steps('done', 'done')), undefined)
})
