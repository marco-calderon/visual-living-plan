import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
  type FitViewOptions,
  type EdgeTypes,
  type NodeTypes,
  type Viewport,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import type { ExecutionCanvasProps } from '../../types.ts'
import { layoutWorkflowNodes } from '../../../layoutWorkflow.ts'
import type { WorkflowDirection } from '../../../../src/workflowLayoutShared.ts'
import { stepNeedsFrame } from '../../stepNeedsFrame.ts'
import {
  ExecutionStepNode,
  PlanRefContext,
  type ExecutionStepNodeData,
  type ExecutionStepNodeType,
} from './ExecutionStepNode.tsx'
import { LoopEdge } from './LoopEdge.tsx'
import { RoutedEdge } from './RoutedEdge.tsx'
import { downSide, sideRoom } from './downEdges.ts'
import { stackedView, stepToShow, type StepBox } from './stackedView.ts'
import { glideAfterSwipe } from './touchGlide.ts'

const nodeTypes = {
  executionStep: ExecutionStepNode,
} satisfies NodeTypes

const edgeTypes = {
  loop: LoopEdge,
  routed: RoutedEdge,
} satisfies EdgeTypes

/** The whole graph, clear of the floating Plan and Workflow bar above and the corner buttons below. */
const FIT_ALL = {
  padding: { top: '88px', bottom: '88px', x: '24px' },
  minZoom: 0.2,
  maxZoom: 1.15,
} satisfies FitViewOptions

/** The canvas height that FIT_ALL keeps free, above and below the graph. */
const FIT_ALL_MARGIN_Y = 2 * 88
const MIN_ZOOM = 0.05

/** A phone held upright. Held sideways, every phone is wider than this. */
const UPRIGHT_PHONE = '(max-width: 480px)'

function subscribeUpright(onChange: () => void): () => void {
  const query = window.matchMedia(UPRIGHT_PHONE)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function useWorkflowDirection(): WorkflowDirection {
  return useSyncExternalStore(subscribeUpright, () => (window.matchMedia(UPRIGHT_PHONE).matches ? 'down' : 'right'))
}

function useResolvedTheme(): { mode: 'light' | 'dark'; accent: string } {
  const [state, setState] = useState(() => ({
    mode: (document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light') as 'light' | 'dark',
    accent: document.documentElement.dataset.accent ?? '',
  }))

  useEffect(() => {
    const root = document.documentElement
    const sync = () => {
      setState({
        mode: root.dataset.theme === 'dark' ? 'dark' : 'light',
        accent: root.dataset.accent ?? '',
      })
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-accent'] })
    window.addEventListener('living-plan-theme', sync)
    return () => {
      observer.disconnect()
      window.removeEventListener('living-plan-theme', sync)
    }
  }, [])

  return state
}

function cssVar(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  return value || fallback
}

type EdgeColors = {
  accent: string
  muted: string
}

/** The part of the canvas a step can be read in. The floating Plan and Workflow bar covers its top. */
function readableBounds(host: HTMLElement): { top: number; left: number; right: number; bottom: number } {
  const { top, left, right, bottom } = host.getBoundingClientRect()
  return { top: top + (Number.parseFloat(cssVar('--view-bar-space', '0')) || 0), left, right, bottom }
}

function toFlowNodes(model: ExecutionCanvasProps['model']): ExecutionStepNodeType[] {
  return model.nodes.map((node) => ({
    id: node.id,
    type: 'executionStep',
    position: node.position,
    data: {
      label: node.label,
      detail: node.detail,
      status: node.status,
      planRef: node.planRef,
      planLabel: node.planLabel,
    },
    ariaLabel: node.planRef
      ? `${node.label}. Plan reference ${node.planLabel ?? node.planRef}`
      : node.label,
    draggable: false,
    connectable: false,
    selectable: Boolean(node.planRef),
  }))
}

function placeMeasuredNodes(
  nodes: ExecutionStepNodeType[],
  edges: Edge[],
  direction: WorkflowDirection,
): ExecutionStepNodeType[] {
  const sizes = new Map<string, { width: number; height: number }>()
  for (const node of nodes) {
    const width = node.measured?.width ?? 0
    const height = node.measured?.height ?? 0
    if (width > 0 && height > 0) sizes.set(node.id, { width, height })
  }
  if (sizes.size !== nodes.length) return nodes

  const laidOut = layoutWorkflowNodes(
    nodes.map((node) => ({
      id: node.id,
      label: node.data.label,
      detail: node.data.detail,
      planRef: node.data.planRef,
      planLabel: node.data.planLabel,
    })),
    edges.map((edge) => ({ from: edge.source, to: edge.target })),
    sizes,
    direction,
  )
  const positionById = new Map(laidOut.map((node) => [node.id, { x: node.x ?? 0, y: node.y ?? 0 }]))
  return nodes.map((node) => {
    const position = positionById.get(node.id)
    if (!position) return node
    if (Math.abs(node.position.x - position.x) <= 0.5 && Math.abs(node.position.y - position.y) <= 0.5) {
      return node
    }
    return { ...node, position }
  })
}

function stepBoxes(nodes: ExecutionStepNodeType[]): StepBox[] {
  return nodes.map((node) => ({
    id: node.id,
    ...node.position,
    width: node.measured?.width ?? 0,
    height: node.measured?.height ?? 0,
  }))
}

function toFlowEdges(model: ExecutionCanvasProps['model'], colors: EdgeColors, direction: WorkflowDirection): Edge[] {
  const down = direction === 'down'
  return model.edges.map((edge) => {
    const sourceSide = edge.sourceSide ?? 'right'
    const targetSide = edge.targetSide ?? 'left'
    const isLoop = edge.source === edge.target
    const closesLoop = !isLoop && (sourceSide !== 'right' || targetSide !== 'left')
    const emphasized = isLoop || closesLoop
    const stroke = emphasized ? colors.accent : colors.muted
    // A self-loop has one shape in a stack, whatever sides the plan names.
    const from = !down ? sourceSide : isLoop ? 'bottom' : downSide(sourceSide)
    const to = !down ? targetSide : isLoop ? 'top' : downSide(targetSide)

    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: `out-${from}`,
      targetHandle: `in-${to}`,
      animated: emphasized,
      type: isLoop ? 'loop' : 'routed',
      data: { label: edge.label, down },
      label: isLoop ? undefined : edge.label,
      markerEnd: { type: MarkerType.ArrowClosed, width: 16, height: 16, color: stroke },
      style: { stroke, strokeWidth: emphasized ? 1.75 : 1.4 },
    }
  })
}

type WorkflowFocusWindow = Window & {
  livingPlanPendingWorkflowFocus?: string | null
  livingPlanWorkflowFocusMissed?: () => void
}

/**
 * The view the person chose by zooming or panning. It outlives the canvas, which unmounts while the
 * Workflow tab is hidden, so coming back to the tab keeps their zoom. Turning the phone moves every
 * step, so it also names the step in the middle, to find the same place in the other direction.
 */
let chosenView: { viewport: Viewport; direction: WorkflowDirection; stepId?: string } | null = null

function stepNearest(nodes: ExecutionStepNodeType[], x: number, y: number): string | undefined {
  let nearest: { id: string; distance: number } | undefined
  for (const box of stepBoxes(nodes)) {
    const distance = Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y)
    if (!nearest || distance < nearest.distance) nearest = { id: box.id, distance }
  }
  return nearest?.id
}

/**
 * This canvas has no edges, so a hard swipe could throw the diagram out of sight. A glide stops, on each
 * axis, where the middle of the window would leave the steps. A finger can still take it further.
 */
function holdMiddle(to: number, from: number, middle: number, start: number, size: number): number {
  const least = Math.min(from, middle - start - size)
  const most = Math.max(from, middle - start)
  return Math.min(most, Math.max(least, to))
}

/** The steps and their links. A status or label change keeps the shape, and keeps the view. */
function shapeKey(model: ExecutionCanvasProps['model']): string {
  return `${model.nodes.map((node) => node.id).join(',')}|${model.edges.map((edge) => `${edge.source}>${edge.target}`).join(',')}`
}

function pendingWorkflowFocus(): string | null {
  const ref = (window as WorkflowFocusWindow).livingPlanPendingWorkflowFocus
  return ref ? ref : null
}

function ReactFlowCanvasInner({ model, readonly = true, onSelectPlanRef }: ExecutionCanvasProps) {
  const { fitView, flowToScreenPosition, getNodesBounds, getViewport, setCenter, setViewport } = useReactFlow()
  const direction = useWorkflowDirection()
  const theme = useResolvedTheme()
  const edgeColors = useMemo<EdgeColors>(
    () => ({
      accent: cssVar('--accent', theme.mode === 'dark' ? '#2dd4bf' : '#0f766e'),
      muted: cssVar('--muted', theme.mode === 'dark' ? '#b7c7c0' : '#5b6b63'),
    }),
    [theme],
  )
  const initialNodes = useMemo(() => toFlowNodes(model), [model])
  const initialEdges = useMemo(() => toFlowEdges(model, edgeColors, direction), [model, edgeColors, direction])
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges)
  const measureKey = nodes
    .map((node) => `${node.id}:${Math.round(node.measured?.width ?? 0)}x${Math.round(node.measured?.height ?? 0)}`)
    .join('|')
  const edgeKey = edges.map((edge) => `${edge.source}>${edge.target}`).join('|')
  const canvasColors = useMemo(
    () => ({
      dot: cssVar('--dot', theme.mode === 'dark' ? 'rgba(232, 243, 238, 0.14)' : 'rgba(20, 32, 27, 0.12)'),
      idle: cssVar('--minimap-idle', theme.mode === 'dark' ? '#64748b' : '#94a3b8'),
      mask: cssVar(
        '--minimap-mask',
        theme.mode === 'dark' ? 'rgba(8, 14, 12, 0.55)' : 'rgba(247, 250, 248, 0.65)',
      ),
    }),
    [theme],
  )

  const hostRef = useRef<HTMLDivElement>(null)
  const placedKey = useRef('')
  /** The new places are set but not rendered yet, so `nodesRef` still has the old ones. */
  const placing = useRef(false)
  const [placements, setPlacements] = useState(0)
  const shapeRef = useRef<string | null>(null)
  // Once the person zooms or pans, updates stop fitting the whole graph. Fit view hands control back.
  const userMoved = useRef(chosenView !== null)
  // Stacked steps open at a readable size. Fit view and a turn of the phone show all of them.
  const framing = useRef<'first' | 'whole'>('first')
  const placedDirection = useRef(direction)
  const keptStep = useRef<string | undefined>(undefined)
  const nodesRef = useRef(nodes)
  nodesRef.current = nodes
  const modelRef = useRef(model)
  modelRef.current = model

  const gliding = useRef<ReturnType<typeof glideAfterSwipe> | null>(null)
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const glide = glideAfterSwipe(host, {
      read: getViewport,
      move(to) {
        const from = getViewport()
        const bounds = getNodesBounds(nodesRef.current)
        const next = {
          x: holdMiddle(to.x, from.x, host.clientWidth / 2, bounds.x * from.zoom, bounds.width * from.zoom),
          y: holdMiddle(to.y, from.y, host.clientHeight / 2, bounds.y * from.zoom, bounds.height * from.zoom),
        }
        void setViewport({ ...next, zoom: from.zoom })
        return next
      },
    })
    gliding.current = glide
    return () => glide.remove()
  }, [getNodesBounds, getViewport, setViewport])

  const focusStep = useCallback(
    (ref: string): boolean => {
      const host = hostRef.current
      const node = nodesRef.current.find((item) => item.data.planRef === ref || item.id === ref)
      if (!host || !node) return false
      const width = node.measured?.width ?? 0
      const height = node.measured?.height ?? 0
      if (width <= 0 || height <= 0) return false
      keptStep.current = undefined

      setNodes((existing) => {
        let changed = false
        const next = existing.map((item) => {
          const match = item.id === node.id
          const className = match ? 'workflow-focus' : undefined
          if (Boolean(item.selected) === match && item.className === className) return item
          changed = true
          return { ...item, selected: match, className }
        })
        return changed ? next : existing
      })

      const topLeft = flowToScreenPosition(node.position)
      const bottomRight = flowToScreenPosition({
        x: node.position.x + width,
        y: node.position.y + height,
      })
      const bounds = readableBounds(host)
      if (
        stepNeedsFrame({
          top: topLeft.y,
          left: topLeft.x,
          right: bottomRight.x,
          bottom: bottomRight.y,
          width,
          zoom: getViewport().zoom,
          bounds,
        })
      ) {
        const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        gliding.current?.stop()
        void fitView({
          nodes: [{ id: node.id }],
          padding: 0.42,
          duration: reduce ? 0 : 200,
          minZoom: 0.2,
          maxZoom: 1.15,
        })
      }
      return true
    },
    [fitView, flowToScreenPosition, getViewport, setNodes],
  )

  const fit = useCallback(() => {
    const host = hostRef.current
    if (!host || host.clientWidth < 40 || host.clientHeight < 40) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const pending = pendingWorkflowFocus()
    if (pending) {
      if (focusStep(pending)) return
      const current = nodesRef.current
      const measured = current.length > 0 && current.every((node) => (node.measured?.width ?? 0) > 0)
      if (!measured) return
      const known = current.some((node) => node.data.planRef === pending || node.id === pending)
      if (!known) {
        ;(window as WorkflowFocusWindow).livingPlanPendingWorkflowFocus = null
        ;(window as WorkflowFocusWindow).livingPlanWorkflowFocusMissed?.()
      }
      return
    }
    if (userMoved.current) return
    gliding.current?.stop()
    if (direction === 'down') {
      const boxes = stepBoxes(nodesRef.current)
      if (boxes.length === 0 || boxes.some((box) => box.width <= 0 || box.height <= 0)) return
      const view = stackedView({
        boxes,
        canvas: { width: host.clientWidth, height: host.clientHeight },
        framing: framing.current,
        stepId: stepToShow(modelRef.current.nodes),
        room: sideRoom(boxes, modelRef.current.edges),
      })
      void setViewport(view, { duration: reduce ? 0 : 200 })
      return
    }
    // A long row may pass the sides and stay legible. A tall graph zooms out further, or its top goes under the bar.
    const graphHeight = getNodesBounds(nodesRef.current).height
    const zoomForHeight = graphHeight > 0 ? (host.clientHeight - FIT_ALL_MARGIN_Y) / graphHeight : FIT_ALL.minZoom
    const minZoom = Math.max(MIN_ZOOM, Math.min(FIT_ALL.minZoom, zoomForHeight))
    void fitView({ ...FIT_ALL, minZoom, duration: reduce ? 0 : 200 })
  }, [direction, fitView, focusStep, getNodesBounds, setViewport])

  /** After a turn, the step the person was looking at stays in the middle, at their zoom, until they move the view. */
  const keepChosenStep = useCallback(() => {
    const host = hostRef.current
    const box = stepBoxes(nodesRef.current).find((item) => item.id === keptStep.current)
    if (!host || !chosenView) return
    gliding.current?.stop()
    if (!box) {
      // The plan no longer has that step, so there is no place to keep.
      keptStep.current = undefined
      userMoved.current = false
      chosenView = null
      fit()
      return
    }
    const { zoom } = chosenView.viewport
    void setViewport({
      x: host.clientWidth / 2 - (box.x + box.width / 2) * zoom,
      y: host.clientHeight / 2 - (box.y + box.height / 2) * zoom,
      zoom,
    })
  }, [fit, setViewport])

  useEffect(() => {
    const shape = shapeKey(model)
    const fresh = toFlowNodes(model)
    setEdges(toFlowEdges(model, edgeColors, direction))
    if (shapeRef.current === shape) {
      // Same steps: update status and text in place. Positions, sizes, and the view stay.
      const byId = new Map(fresh.map((node) => [node.id, node]))
      setNodes((existing) =>
        existing.map((item) => {
          const next = byId.get(item.id)
          return next ? { ...item, data: next.data, ariaLabel: next.ariaLabel, selectable: next.selectable } : item
        }),
      )
      return
    }
    shapeRef.current = shape
    placedKey.current = ''
    setNodes(fresh)
    const frame = requestAnimationFrame(() => {
      fit()
    })
    return () => cancelAnimationFrame(frame)
  }, [model, edgeColors, direction, setNodes, setEdges, fit])

  // Follow the running step: when it changes and sits outside the view, pan to it at the current zoom.
  const activeId = model.nodes.find((node) => node.status === 'active')?.id ?? null
  const followed = useRef<string | null>(chosenView ? null : activeId)
  // The canvas came back with a chosen view, and its steps are not placed yet.
  const comingBack = useRef(chosenView !== null)
  useEffect(() => {
    if (placing.current || placedKey.current === '') return
    const returning = comingBack.current
    comingBack.current = false
    if (!activeId || followed.current === activeId || pendingWorkflowFocus()) return
    const host = hostRef.current
    const node = nodesRef.current.find((item) => item.id === activeId)
    const width = node?.measured?.width ?? 0
    const height = node?.measured?.height ?? 0
    if (!host || !node || width <= 0 || height <= 0) return
    // The phone was turned while the diagram was hidden. The step the person had in the middle goes first.
    followed.current = activeId
    if (returning && keptStep.current) return
    keptStep.current = undefined
    const topLeft = flowToScreenPosition(node.position)
    const bottomRight = flowToScreenPosition({ x: node.position.x + width, y: node.position.y + height })
    const bounds = readableBounds(host)
    const marginX = (bounds.right - bounds.left) * 0.08
    const marginY = (bounds.bottom - bounds.top) * 0.08
    const inView =
      topLeft.x >= bounds.left + marginX &&
      bottomRight.x <= bounds.right - marginX &&
      topLeft.y >= bounds.top + marginY &&
      bottomRight.y <= bounds.bottom - marginY
    if (inView) return
    gliding.current?.stop()
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    void setCenter(node.position.x + width / 2, node.position.y + height / 2, {
      zoom: getViewport().zoom,
      duration: reduce ? 0 : 300,
    })
  }, [activeId, measureKey, placements, flowToScreenPosition, getViewport, setCenter])

  // Card height follows the label, so the first positions are an estimate.
  // Once React Flow measures the cards, ELK runs again and the edge router
  // uses those real boxes.
  useLayoutEffect(() => {
    if (nodes.length === 0 || nodes.some((node) => (node.measured?.width ?? 0) <= 0 || (node.measured?.height ?? 0) <= 0)) {
      return
    }
    const key = `${direction}|${measureKey}|${edgeKey}`
    if (placedKey.current === key) {
      if (placing.current) {
        placing.current = false
        setPlacements((count) => count + 1)
      }
      return
    }
    placedKey.current = key
    if (placedDirection.current !== direction) {
      placedDirection.current = direction
      framing.current = 'whole'
      gliding.current?.stop()
      // Turned as the finger left, before its view was saved. There is no place to keep, so all steps show.
      if (!chosenView) userMoved.current = false
    }
    if (userMoved.current && chosenView && chosenView.direction !== direction) keptStep.current = chosenView.stepId
    const next = placeMeasuredNodes(nodes, edges, direction)
    if (next.every((node, index) => node === nodes[index])) {
      // One step keeps its place at the origin, but a plan that shrank to it needs a new view.
      if (!userMoved.current) requestAnimationFrame(() => fit())
      return
    }
    placing.current = true
    setNodes(next)
    requestAnimationFrame(() => {
      if (keptStep.current && !pendingWorkflowFocus()) keepChosenStep()
      else fit()
    })
  }, [direction, measureKey, edgeKey, nodes, edges, setNodes, fit, keepChosenStep])

  useEffect(() => {
    const onFocus = () => {
      requestAnimationFrame(() => fit())
    }
    window.addEventListener('living-plan-focus-workflow', onFocus)
    return () => window.removeEventListener('living-plan-focus-workflow', onFocus)
  }, [fit])

  useEffect(() => {
    const host = hostRef.current
    if (!host || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      // Safari can report a turn before the canvas has its new size.
      if (keptStep.current && !pendingWorkflowFocus()) requestAnimationFrame(keepChosenStep)
      else fit()
    })
    observer.observe(host)
    return () => observer.disconnect()
  }, [fit, keepChosenStep])

  const openPlanRef = useCallback(
    (planRef: string) => {
      if (!planRef) return
      onSelectPlanRef?.(planRef)
    },
    [onSelectPlanRef],
  )

  return (
    <PlanRefContext.Provider value={openPlanRef}>
    <div ref={hostRef} className="execution-canvas-host">
    <ReactFlow
      nodes={nodes}
      edges={edges}
      onNodesChange={onNodesChange}
      onEdgesChange={readonly ? undefined : onEdgesChange}
      onNodeClick={(_event, node) => {
        const planRef = (node.data as ExecutionStepNodeData).planRef
        if (planRef) openPlanRef(planRef)
      }}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      nodesDraggable={!readonly}
      nodesConnectable={false}
      elementsSelectable
      panOnDrag
      zoomOnScroll
      minZoom={MIN_ZOOM}
      maxZoom={1.5}
      colorMode={theme.mode}
      fitView={chosenView === null}
      fitViewOptions={FIT_ALL}
      defaultViewport={chosenView?.viewport}
      onMoveStart={(event) => {
        // A gesture carries an event. Fitting and following do not.
        if (!event) return
        userMoved.current = true
        keptStep.current = undefined
      }}
      onMoveEnd={(_event, viewport) => {
        const host = hostRef.current
        if (!userMoved.current || !host) return
        const middleX = (host.clientWidth / 2 - viewport.x) / viewport.zoom
        const middleY = (host.clientHeight / 2 - viewport.y) / viewport.zoom
        chosenView = {
          viewport,
          direction: placedDirection.current,
          stepId: stepNearest(nodesRef.current, middleX, middleY),
        }
      }}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={18} size={1} color={canvasColors.dot} />
      <Controls
        showInteractive={false}
        fitViewOptions={FIT_ALL}
        onZoomIn={() => {
          userMoved.current = true
          keptStep.current = undefined
        }}
        onZoomOut={() => {
          userMoved.current = true
          keptStep.current = undefined
        }}
        onFitView={() => {
          userMoved.current = false
          keptStep.current = undefined
          chosenView = null
          // The running step is in this view. Later updates do not go to it again.
          followed.current = activeId
          framing.current = 'whole'
          // The step a jump asked for is behind the reader now. Without this, fit() goes back to it.
          ;(window as WorkflowFocusWindow).livingPlanPendingWorkflowFocus = null
          // The button's own fit ends after this call. In a stack, the view for it comes last.
          if (direction === 'down') void fitView({ ...FIT_ALL, minZoom: MIN_ZOOM }).then(() => fit())
          else fit()
        }}
      />
      <MiniMap
        pannable
        zoomable
        style={{ width: 112, height: 74 }}
        maskColor={canvasColors.mask}
        nodeColor={(node) => {
          const status = (node.data as { status?: string } | undefined)?.status
          if (status === 'done') return theme.mode === 'dark' ? '#4ade80' : '#166534'
          if (status === 'active') return edgeColors.accent
          if (status === 'failed') return theme.mode === 'dark' ? '#f87171' : '#b42318'
          if (status === 'blocked') return theme.mode === 'dark' ? '#fbbf24' : '#b45309'
          return canvasColors.idle
        }}
      />
    </ReactFlow>
    </div>
    </PlanRefContext.Provider>
  )
}

export function ReactFlowExecutionCanvas(props: ExecutionCanvasProps) {
  const frameRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return

    const update = () => {
      setVisible(frame.clientWidth > 0 && frame.clientHeight > 0)
    }

    update()
    const observer = new ResizeObserver(update)
    observer.observe(frame)
    return () => observer.disconnect()
  }, [])

  return (
    <div className="execution-canvas" ref={frameRef}>
      {visible ? (
        <ReactFlowProvider>
          <ReactFlowCanvasInner {...props} />
        </ReactFlowProvider>
      ) : null}
    </div>
  )
}
