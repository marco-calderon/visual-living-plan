import { MiniMap, ReactFlow, ReactFlowProvider, useReactFlow, type Edge, type Node, type NodeProps, type Viewport } from '@xyflow/react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent } from 'react'
import type { PlanGroup } from '../../src/dashboardFormat.ts'
import type { ProgressPlan } from '../../src/planSteps.ts'
import { ProjectTile } from '../dashboard/ProjectTile.tsx'
import { glideAfterSwipe } from '../execution-canvas/adapters/reactFlow/touchGlide.ts'
import { holdView, layoutBoard, leastZoom, MOST_ZOOM, PLAN_HEAD, viewOf, widestBoard, zoomBy, type Board, type BoardFrame, type BoardPlan, type Size, type View } from './boardLayout.ts'
import { FlowChanges } from './FlowChanges.tsx'
import { diagramElements, linkEdgeTypes, openStep, READ_ONLY_FLOW, stepNodeTypes } from './flowParts.tsx'
import { PlanName, PlanQuestions, PlanRing } from './PlanName.tsx'
import { stepsDone } from '../../src/stepLine.ts'

/** Below this zoom a step's text is too small to read, so the cards show only their icon, larger. */
const FAR_ZOOM = 0.42

/** Below this zoom not even the icons can be told apart. */
const DOTS_ZOOM = 0.2

/** A phone opens on its first project at this zoom, where a name can be read. */
const PHONE_ZOOM = 0.62
const PHONE_WIDTH = 720

const MOVE_MS = 250

type FrameNodeType = Node<{ frame: BoardFrame }, 'project'>
type PlanNodeType = Node<{ at: BoardPlan }, 'plan'>

function ProjectNode({ data: { frame } }: NodeProps<FrameNodeType>) {
  return (
    <div className="progress-frame">
      <h2>
        <ProjectTile project={frame.key ? frame.name : ''} />
        {frame.name} <small>{frame.plans.length}</small>
      </h2>
    </div>
  )
}

function PlanNode({ data: { at } }: NodeProps<PlanNodeType>) {
  const { plan } = at
  return (
    <div className="progress-board-plan">
      <PlanRing plan={plan} />
      <PlanName plan={plan} />
      <PlanQuestions plan={plan} />
      <span className="progress-meta">{plan.steps?.nodes.length ? `${stepsDone(plan.steps)} of ${plan.steps.nodes.length}` : 'No steps'}</span>
    </div>
  )
}

const nodeTypes = { ...stepNodeTypes, project: ProjectNode, plan: PlanNode }

function boardElements(board: Board): { nodes: Node[]; edges: Edge[] } {
  const nodes: Node[] = []
  const edges: Edge[] = []
  for (const frame of board.frames) {
    nodes.push({
      id: `project:${frame.key}`,
      type: 'project',
      position: { x: frame.x, y: frame.y },
      width: frame.width,
      height: frame.height,
      // Under the lines, which are under the cards.
      zIndex: -1,
      data: { frame },
    })
    for (const at of frame.plans) {
      nodes.push({
        id: `plan:${at.plan.id}`,
        type: 'plan',
        position: { x: at.x, y: at.y },
        width: frame.x + frame.width - at.x,
        height: PLAN_HEAD,
        data: { at },
      })
      const drawn = diagramElements(at.plan, at.diagram, at.x, at.y + PLAN_HEAD)
      nodes.push(...drawn.nodes)
      edges.push(...drawn.edges)
    }
  }
  return { nodes, edges }
}

const MAP_COLOR: Record<string, string> = {
  done: 'var(--dash-done)',
  active: 'var(--dash-on)',
  failed: 'var(--dash-delete)',
  blocked: 'var(--dash-stopped)',
}

function mapColor(node: Node): string {
  if (node.type !== 'executionStep') return 'transparent'
  const { status, asks } = node.data as { status: string; asks?: boolean }
  return asks ? 'var(--dash-on)' : (MAP_COLOR[status] ?? 'var(--progress-line)')
}

function openingView(board: Board, stage: Size): View {
  const first = board.frames[0]
  if (!first) return viewOf({ x: 0, y: 0, ...board }, board, stage)
  if (stage.width <= PHONE_WIDTH) return viewOf(first, board, stage, PHONE_ZOOM)
  // With very many plans, all of them at once are only dots.
  return leastZoom(board, stage) < DOTS_ZOOM ? viewOf(first, board, stage, FAR_ZOOM) : viewOf({ x: 0, y: 0, ...board }, board, stage)
}

function Stage({ groups, stage }: { groups: PlanGroup<ProgressPlan>[]; stage: Size }) {
  const flow = useReactFlow()
  const phone = stage.width <= PHONE_WIDTH
  const board = useMemo(() => (phone ? layoutBoard(groups, 1) : widestBoard(groups, stage)), [groups, phone, stage])
  const { nodes, edges } = useMemo(() => boardElements(board), [board])
  const plans = useMemo(() => groups.flatMap((group) => group.plans), [groups])
  const sections = useMemo(() => board.frames.map((frame) => ({ id: `project:${frame.key}`, plans: frame.plans.map(({ plan }) => plan.id) })), [board])
  /** The view the person chose. Until they choose one, the opening view follows the content and the window. */
  const [chosen, setChosen] = useState<View | null>(null)
  const view = useMemo(() => {
    if (!chosen) return openingView(board, stage)
    return holdView({ ...chosen, zoom: Math.max(chosen.zoom, leastZoom(board, stage)) }, board, stage)
  }, [chosen, board, stage])

  const moving = useRef(0)
  useEffect(() => () => cancelAnimationFrame(moving.current), [])

  const host = useRef<HTMLDivElement>(null)
  const gliding = useRef<ReturnType<typeof glideAfterSwipe> | null>(null)
  const held = useRef({ view, board, stage })
  useLayoutEffect(() => {
    held.current = { view, board, stage }
  }, [view, board, stage])
  useEffect(() => {
    if (!host.current) return
    const glide = glideAfterSwipe(host.current, {
      read: () => held.current.view,
      move(to) {
        const { view, board, stage } = held.current
        const next = holdView({ ...to, zoom: view.zoom }, board, stage)
        setChosen(next)
        return next
      },
    })
    gliding.current = glide
    return () => glide.remove()
  }, [])

  /** React Flow's own animation stops as soon as the held view is written back, so the canvas moves itself. */
  function show(next: View) {
    gliding.current?.stop()
    cancelAnimationFrame(moving.current)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setChosen(next)
    const from = view
    const start = performance.now()
    const step = (time: number) => {
      const share = Math.min(1, Math.max(0, (time - start) / MOVE_MS))
      const part = 1 - (1 - share) ** 3
      const mix = (a: number, b: number) => a + (b - a) * part
      setChosen(share === 1 ? next : { x: mix(from.x, next.x), y: mix(from.y, next.y), zoom: mix(from.zoom, next.zoom) })
      if (share < 1) moving.current = requestAnimationFrame(step)
    }
    moving.current = requestAnimationFrame(step)
  }

  /** The keyboard goes to links out of sight. The canvas moves to them, and the browser must not scroll it. */
  function showFocused(event: FocusEvent<HTMLElement>) {
    if (!(event.target instanceof HTMLElement) || !event.target.matches(':focus-visible')) return
    const id = event.target.closest<HTMLElement>('.react-flow__node')?.dataset.id
    const node = id ? flow.getNode(id) : undefined
    if (!node) return
    const zoom = Math.max(view.zoom, PHONE_ZOOM)
    const x = stage.width / 2 - (node.position.x + Math.min(node.width ?? 0, 240) / 2) * zoom
    const y = stage.height / 2 - (node.position.y + (node.height ?? 0) / 2) * zoom
    show(holdView({ x, y, zoom }, board, stage))
  }

  return (
    <>
      <nav className="progress-projects" aria-label="Projects">
        {board.frames.map((frame) => (
          <button key={frame.key} type="button" onClick={() => show(viewOf(frame, board, stage, phone ? PHONE_ZOOM : 0))}>
            <ProjectTile project={frame.key ? frame.name : ''} />
            <span>{frame.name}</span>
          </button>
        ))}
      </nav>
      <div className="progress-flow progress-canvas" data-far={view.zoom < FAR_ZOOM ? '' : undefined} onFocus={showFocused} ref={host}>
        <ReactFlow
          {...READ_ONLY_FLOW}
          id="progress-board"
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={linkEdgeTypes}
          onNodeClick={openStep}
          viewport={view}
          onViewportChange={(next: Viewport) => setChosen(holdView(next, board, stage))}
          onMoveStart={(event) => {
            // A finger on the canvas stops its movement. React Flow also calls this for the canvas's own steps, without a DOM event.
            if (event instanceof Event) cancelAnimationFrame(moving.current)
          }}
          minZoom={leastZoom(board, stage)}
          maxZoom={MOST_ZOOM}
          panOnDrag
          panOnScroll
          zoomOnScroll={false}
          zoomOnPinch
        >
          {phone ? null : <MiniMap pannable zoomable nodeColor={mapColor} nodeBorderRadius={16} ariaLabel="Map of all plans" style={{ width: 180, height: 120 }} />}
        </ReactFlow>
      </div>
      <FlowChanges host={host} plans={plans} place={stage} sections={sections} moveView={!chosen} />
      <div className="progress-zoom" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => show(zoomBy(view, 1.3, board, stage))}>
          <Plus aria-hidden="true" />
        </button>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => show(zoomBy(view, 1 / 1.3, board, stage))}>
          <Minus aria-hidden="true" />
        </button>
        <button type="button" aria-label="Show all plans" title="Show all plans" onClick={() => show(viewOf({ x: 0, y: 0, ...board }, board, stage))}>
          <Maximize aria-hidden="true" />
        </button>
      </div>
    </>
  )
}

/** Every plan's diagram on one canvas, a frame for each project. The canvas ends where its content ends. */
export function ProgressBoard({ groups }: { groups: PlanGroup<ProgressPlan>[] }) {
  const host = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<Size | null>(null)
  useLayoutEffect(() => {
    const box = host.current
    if (!box) return
    const read = () => {
      if (box.clientWidth > 0 && box.clientHeight > 0) setStage({ width: box.clientWidth, height: box.clientHeight })
    }
    read()
    const observer = new ResizeObserver(read)
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  return (
    <div className="progress-stage" ref={host}>
      {stage ? (
        <ReactFlowProvider>
          <Stage groups={groups} stage={stage} />
        </ReactFlowProvider>
      ) : null}
    </div>
  )
}
