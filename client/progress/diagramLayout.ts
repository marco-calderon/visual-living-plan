import type { PlanStep, PlanSteps } from '../../src/planSteps.ts'
import { portPoint, routeWorkflowEdges, type Point, type RoutedNode } from '../execution-canvas/adapters/reactFlow/routeEdges.ts'
import { layoutWorkflowNodes } from '../layoutWorkflow.ts'
import { forwardLinks } from '../../src/stepLine.ts'

/** Every step card has one size here, so a diagram needs no measuring and all of them line up. */
export const CARD = { width: 204, height: 72 }

/** The gap between two columns. A label on a link needs the wider one. */
const GAP = 56
const LABEL_GAP = 120
const LANE_GAP = 20

/** How far above the middle of a card its self-loop reaches, with the label. */
const LOOP_REACH = 112
const LABEL_REACH = 10
/** How far a self-loop goes past both sides of its card. */
const LOOP_SIDE = 28

export type DiagramLink = {
  id: string
  from: string
  to: string
  label?: string
  fromSide: 'top' | 'right' | 'bottom' | 'left'
  toSide: 'top' | 'right' | 'bottom' | 'left'
  /** Absent on a step that links to itself: LoopEdge draws that one. */
  route?: { points: Point[]; label: Point }
}

export type Diagram = {
  width: number
  height: number
  steps: Array<{ step: PlanStep; x: number; y: number }>
  links: DiagramLink[]
}

type Places = Pick<Diagram, 'width' | 'height' | 'links'> & { at: Map<string, { x: number; y: number }> }

/** Layouts by shape. A refresh that only changes a status keeps every place. */
const placed = new Map<string, Places>()
/** Far over the plans of one account: with fewer places than plans, each refresh would lay all of them out again. */
const PLACED_LIMIT = 5000

function place(steps: PlanSteps): Places {
  const labelled = steps.links.some((link) => link.label && link.from !== link.to)
  const laidOut = layoutWorkflowNodes(
    steps.nodes.map((step) => ({ id: step.id, label: step.label })),
    // A link back to an earlier step must not move that step after its own followers.
    [...forwardLinks(steps)].flatMap(([from, targets]) => targets.map((to) => ({ from, to }))),
    new Map(steps.nodes.map((step) => [step.id, CARD])),
    'right',
    {
      'elk.spacing.nodeNode': String(LANE_GAP),
      'elk.layered.spacing.nodeNodeBetweenLayers': String(labelled ? LABEL_GAP : GAP),
      // Steps side by side keep the plan's order from top to bottom.
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
    },
  )
  const boxes: RoutedNode[] = laidOut.map((node) => ({ id: node.id, x: node.x, y: node.y, ...CARD }))
  const boxById = new Map(boxes.map((box) => [box.id, box]))
  const links = steps.links.map((link, index) => ({
    ...link,
    id: `${link.from}-${link.to}-${index}`,
    fromSide: link.fromSide ?? ('right' as const),
    toSide: link.toSide ?? ('left' as const),
  }))
  const routes = new Map(
    routeWorkflowEdges(
      boxes,
      links
        .filter((link) => link.from !== link.to)
        .map((link) => ({
          id: link.id,
          source: link.from,
          target: link.to,
          sourceSide: link.fromSide,
          targetSide: link.toSide,
          sourcePoint: portPoint(boxById.get(link.from)!, link.fromSide, 'source'),
          targetPoint: portPoint(boxById.get(link.to)!, link.toSide, 'target'),
        })),
    ).map((route) => [route.id, route]),
  )

  // A link back runs outside the cards, so the diagram is as large as its cards and its lines.
  const xs = boxes.flatMap((box) => [box.x, box.x + box.width])
  const ys = boxes.flatMap((box) => [box.y, box.y + box.height])
  for (const link of links) {
    const route = routes.get(link.id)
    for (const point of route?.points ?? []) {
      xs.push(point.x)
      ys.push(point.y)
    }
    if (route && link.label) ys.push(route.labelY - LABEL_REACH, route.labelY + LABEL_REACH)
    if (link.from === link.to) {
      const box = boxById.get(link.from)!
      ys.push(box.y + CARD.height / 2 - LOOP_REACH)
      xs.push(box.x - LOOP_SIDE, box.x + box.width + LOOP_SIDE)
    }
  }
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  return {
    width: Math.max(...xs) - left,
    height: Math.max(...ys) - top,
    at: new Map(boxes.map((box) => [box.id, { x: box.x - left, y: box.y - top }])),
    links: links.map((link) => {
      const route = routes.get(link.id)
      if (!route) return link
      const move = (point: Point) => ({ x: point.x - left, y: point.y - top })
      return { ...link, route: { points: route.points.map(move), label: move({ x: route.labelX, y: route.labelY }) } }
    }),
  }
}

/** One plan's diagram, placed from 0, 0. The same layout and line routing as the plan's Workflow tab. */
export function layoutDiagram(steps: PlanSteps): Diagram {
  if (steps.nodes.length === 0) return { width: 0, height: 0, steps: [], links: [] }
  const shape = JSON.stringify([steps.nodes.map((step) => step.id), steps.links])
  let places = placed.get(shape)
  if (!places) {
    places = place(steps)
    if (placed.size >= PLACED_LIMIT) placed.delete(placed.keys().next().value!)
    placed.set(shape, places)
  }
  const { at, width, height, links } = places
  return { width, height, links, steps: steps.nodes.map((step) => ({ step, ...at.get(step.id)! })) }
}
