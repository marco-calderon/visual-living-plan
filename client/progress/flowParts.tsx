import { BaseEdge, EdgeLabelRenderer, MarkerType, type Edge, type EdgeProps } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { planRefHash } from '../../src/planRefNavigation.ts'
import type { ProgressPlan } from '../../src/planSteps.ts'
import { ExecutionStepNode, type ExecutionStepNodeType } from '../execution-canvas/adapters/reactFlow/ExecutionStepNode.tsx'
import { LoopEdge } from '../execution-canvas/adapters/reactFlow/LoopEdge.tsx'
import type { Point } from '../execution-canvas/adapters/reactFlow/routeEdges.ts'
import { CARD, type Diagram } from './diagramLayout.ts'
import { planHref } from './planHref.ts'
import { stepAsks } from '../../src/stepLine.ts'

type PlacedEdgeType = Edge<{ path: string; at: Point; label?: string }, 'placed'>

/**
 * A line whose path is already known. The Workflow tab's RoutedEdge finds its path among all the
 * cards on the canvas, which here belong to many plans.
 */
function PlacedEdge({ markerEnd, style, data }: EdgeProps<PlacedEdgeType>) {
  if (!data) return null
  const { path, at, label } = data
  return (
    <>
      <BaseEdge path={path} markerEnd={markerEnd} style={style} interactionWidth={0} />
      {label ? (
        <EdgeLabelRenderer>
          <div className="rf-edge-label nodrag nopan" style={{ transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }}>
            {label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  )
}

/** The step cards of the plan's Workflow tab. */
export const stepNodeTypes = { executionStep: ExecutionStepNode }

export const linkEdgeTypes = { placed: PlacedEdge, loop: LoopEdge }

/** Nothing here can be edited, selected, or moved. */
export const READ_ONLY_FLOW = {
  nodesDraggable: false,
  nodesConnectable: false,
  nodesFocusable: false,
  edgesFocusable: false,
  elementsSelectable: false,
  zoomOnDoubleClick: false,
  deleteKeyCode: null,
  colorMode: 'system',
  proOptions: { hideAttribution: true },
} as const

const DONE = 'var(--dash-done)'
const LINE = 'var(--progress-line)'

/** One plan's cards and lines, with its first card at `x`, `y`. Ids start with the plan's, so many plans fit on one canvas. */
export function diagramElements(plan: ProgressPlan, diagram: Diagram, x = 0, y = 0): { nodes: ExecutionStepNodeType[]; edges: Edge[] } {
  const page = planHref(plan)
  const open = plan.status === 'running'
  const done = new Set(diagram.steps.filter(({ step }) => step.status === 'done').map(({ step }) => step.id))
  return {
    nodes: diagram.steps.map(({ step, ...at }) => ({
      id: `${plan.id}/${step.id}`,
      type: 'executionStep',
      position: { x: x + at.x, y: y + at.y },
      ...CARD,
      // React Flow then keeps the lines while it draws a card again, and does not measure the card first.
      measured: CARD,
      data: {
        label: step.label,
        detail: step.detail,
        status: step.status,
        asks: stepAsks(step, open),
        // Without a page to open, the card is not a link.
        ...(page ? { planRef: step.ref, href: step.ref ? `${page}${planRefHash(step.ref)}` : page } : {}),
      },
    })),
    edges: diagram.links.map((link) => {
      const stroke = done.has(link.from) ? DONE : LINE
      const edge = {
        id: `${plan.id}/${link.id}`,
        source: `${plan.id}/${link.from}`,
        target: `${plan.id}/${link.to}`,
        markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: stroke },
        style: { stroke, strokeWidth: 1.5 },
      }
      if (!link.route) return { ...edge, type: 'loop', sourceHandle: 'out-right', targetHandle: 'in-left', data: { label: link.label } }
      const { points, label } = link.route
      return {
        ...edge,
        type: 'placed',
        sourceHandle: `out-${link.fromSide}`,
        targetHandle: `in-${link.toSide}`,
        data: {
          // The router's lines have square corners, so its points are the whole path.
          path: points.map((point, index) => `${index === 0 ? 'M' : 'L'} ${x + point.x} ${y + point.y}`).join(' '),
          at: { x: x + label.x, y: y + label.y },
          label: link.label,
        },
      }
    }),
  }
}

/** A click anywhere on a card opens its step. The label is the link, for a new tab and for the keyboard. */
export function openStep(event: { target: EventTarget | null }, node: { data: unknown }): void {
  const href = (node.data as { href?: string }).href
  if (!href || (event.target instanceof Element && event.target.closest('a'))) return
  window.location.assign(href)
}
