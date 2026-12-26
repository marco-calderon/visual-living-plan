import type { ExecutionCanvasEdge } from '../../types.ts'
import type { Point, PortSide, RoutedNode, WorkflowRoute } from './routeEdges.ts'

/** Plans name sides for a left-to-right diagram. Stacked steps turn it over its diagonal: what was above is at the left. */
const DOWN_SIDE: Record<PortSide, PortSide> = { right: 'bottom', left: 'top', top: 'left', bottom: 'right' }

/** Where an edge back to an earlier step runs, beside the stack. */
export const RETURN_SIDE = 'left' satisfies RailSide

export type RailSide = 'left' | 'right'

/** How far a self-loop stays from its card, at the side and above and below. */
const LOOP_OUT = 28
const LOOP_STUB = 22

/** The first rail beside the stack clears a self-loop. Each further return gets its own. */
const RAIL_OUT = 46
const RAIL_GAP = 22
const LABEL_HEIGHT = 22

export function downSide(side: PortSide): PortSide {
  return DOWN_SIDE[side]
}

/** The square path of a step that repeats: out at the bottom, up the left side, in at the top. */
export function downLoop(source: Point, target: Point, cardWidth: number): { path: string; labelX: number; labelY: number } {
  const x = Math.min(source.x, target.x) - cardWidth / 2 - LOOP_OUT
  const below = source.y + LOOP_STUB
  const above = target.y - LOOP_STUB
  return {
    path: `M ${source.x} ${source.y}L ${source.x} ${below}L ${x} ${below}L ${x} ${above}L ${target.x} ${above}L ${target.x} ${target.y}`,
    labelX: x + 8,
    labelY: (source.y + target.y) / 2,
  }
}

/** The side an edge runs beside the stack on, if it does. `from` and `to` are sides of stacked steps. */
export function railSide(source: RoutedNode, target: RoutedNode, from: PortSide, to: PortSide): RailSide | undefined {
  if (from === to && (from === 'left' || from === 'right')) return from
  if (from === 'bottom' && to === 'top' && target.y < source.y) return RETURN_SIDE
  return undefined
}

export type RailEdge = { id: string; source: string; target: string; side: RailSide }

/**
 * Edges beside the stack, each on its own rail. An end leaves its card sideways, unless another card
 * of the same row is in the way. Then it uses the free space between the rows.
 */
export function routeRails(nodes: RoutedNode[], edges: RailEdge[]): WorkflowRoute[] {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const middle = (node: RoutedNode) => node.y + node.height / 2
  const pairs = edges.flatMap((edge) => {
    const source = byId.get(edge.source)
    const target = byId.get(edge.target)
    return source && target ? [{ edge, source, target, span: Math.abs(middle(source) - middle(target)) }] : []
  })
  // The shortest is the innermost, so nested returns do not cross.
  pairs.sort((a, b) => a.span - b.span || a.edge.id.localeCompare(b.edge.id))

  const lanes = { left: 0, right: 0 }
  const labels: number[] = []
  return pairs.map(({ edge, source, target }) => {
    const sign = edge.side === 'left' ? -1 : 1
    const edges = nodes.map((node) => (sign < 0 ? node.x : node.x + node.width))
    const out = RAIL_OUT + lanes[edge.side] * RAIL_GAP
    lanes[edge.side] += 1
    const rail = sign < 0 ? Math.min(...edges) - out : Math.max(...edges) + out

    const end = (node: RoutedNode, gapSide: 'above' | 'below'): Point[] => {
      const row = nodes.filter((other) => other.y < node.y + node.height && other.y + other.height > node.y)
      const blocked = row.some(
        (other) =>
          other !== node &&
          (sign < 0 ? other.x < node.x : other.x > node.x) &&
          other.y - 8 < middle(node) &&
          other.y + other.height + 8 > middle(node),
      )
      if (!blocked) {
        const y = middle(node)
        return [{ x: sign < 0 ? node.x : node.x + node.width, y }, { x: rail, y }]
      }
      const x = node.x + node.width / 2
      const y =
        gapSide === 'below'
          ? Math.max(...row.map((other) => other.y + other.height)) + LOOP_STUB
          : Math.min(...row.map((other) => other.y)) - LOOP_STUB
      return [{ x, y: gapSide === 'below' ? node.y + node.height : node.y }, { x, y }, { x: rail, y }]
    }

    const points = [...end(source, 'below'), ...end(target, 'above').reverse()]
    let labelY = (middle(source) + middle(target)) / 2
    while (labels.some((used) => Math.abs(used - labelY) < LABEL_HEIGHT)) labelY += LABEL_HEIGHT
    labels.push(labelY)
    return {
      id: edge.id,
      points,
      path: points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`).join(''),
      labelX: rail - sign * 8,
      labelY,
      labelAnchor: edge.side,
    }
  })
}

/** Space beside the stack for the edges that run there and their labels, so a view of the steps shows them too. */
export function sideRoom(boxes: RoutedNode[], edges: ExecutionCanvasEdge[]): { left: number; right: number } {
  const byId = new Map(boxes.map((box) => [box.id, box]))
  const room = { left: 0, right: 0 }
  const lanes = { left: 0, right: 0 }
  for (const edge of edges) {
    const source = byId.get(edge.source)
    const target = byId.get(edge.target)
    if (!source || !target) continue
    const label = edge.label ? edge.label.length * 7 + 14 : 0
    if (source === target) {
      room.left = Math.max(room.left, LOOP_OUT + label)
      continue
    }
    const side = railSide(source, target, downSide(edge.sourceSide ?? 'right'), downSide(edge.targetSide ?? 'left'))
    if (!side) continue
    room[side] = Math.max(room[side], RAIL_OUT + lanes[side] * RAIL_GAP + label)
    lanes[side] += 1
  }
  return room
}
