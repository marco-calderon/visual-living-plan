import { ReactFlow } from '@xyflow/react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { ProgressPlan, PlanSteps } from '../../src/planSteps.ts'
import { CARD, layoutDiagram } from './diagramLayout.ts'
import { FlowChanges } from './FlowChanges.tsx'
import { diagramElements, linkEdgeTypes, openStep, READ_ONLY_FLOW, stepNodeTypes } from './flowParts.tsx'
import { currentStep } from '../../src/stepLine.ts'

/** What stays visible to the left of the current step when the diagram opens. */
const LEAD = 96

/**
 * One plan's diagram on one line, in an open row. React Flow draws it at full size and the browser
 * scrolls it, so a finger on it still scrolls the page up and down.
 */
export function PlanDiagram({ plan, steps }: { plan: ProgressPlan; steps: PlanSteps }) {
  const diagram = useMemo(() => layoutDiagram(steps), [steps])
  const { nodes, edges } = useMemo(() => diagramElements(plan, diagram), [plan, diagram])
  const plans = useMemo(() => [plan], [plan])
  const flow = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState({ left: false, right: false })
  /** Set while the mouse drags the diagram, and until the click that ends the drag has passed. */
  const dragged = useRef(false)

  function readMore() {
    const box = scroller.current
    if (!box) return
    const left = box.scrollLeft > 4
    const right = box.scrollLeft < box.scrollWidth - box.clientWidth - 4
    setMore((last) => (last.left === left && last.right === right ? last : { left, right }))
  }

  // Opens on the step the plan is at. Later refreshes leave the scroll where the person put it.
  const opened = useRef(false)
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box) return
    if (!opened.current) {
      opened.current = true
      const now = currentStep(steps, plan.status === 'running')
      const at = diagram.steps.find(({ step }) => step === now)
      if (at) box.scrollLeft = at.x - LEAD
    }
    readMore()
    const observer = new ResizeObserver(readMore)
    observer.observe(box)
    return () => observer.disconnect()
  }, [diagram, steps, plan.status])

  function move(direction: 1 | -1) {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    scroller.current?.scrollBy({ left: direction * CARD.width * 2.5, behavior: still ? 'auto' : 'smooth' })
  }

  /** A mouse has no sideways swipe, so it can also drag the line. */
  function startDrag(event: PointerEvent<HTMLDivElement>) {
    const box = scroller.current
    if (event.pointerType !== 'mouse' || event.button !== 0 || !box) return
    const from = { x: event.clientX, scroll: box.scrollLeft }
    dragged.current = false
    const follow = (next: globalThis.PointerEvent) => {
      const by = next.clientX - from.x
      if (!dragged.current && Math.abs(by) < 4) return
      dragged.current = true
      box.dataset.dragging = ''
      box.scrollLeft = from.scroll - by
    }
    const stop = () => {
      window.removeEventListener('pointermove', follow)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      delete box.dataset.dragging
    }
    window.addEventListener('pointermove', follow)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  return (
    <div className="progress-diagram" data-left={more.left ? '' : undefined} data-right={more.right ? '' : undefined}>
      <div
        className="progress-diagram-scroll"
        ref={scroller}
        role="group"
        aria-label={`Steps of ${plan.title}`}
        tabIndex={0}
        onScroll={readMore}
        onPointerDown={startDrag}
        onClickCapture={(event) => {
          if (!dragged.current) return
          dragged.current = false
          event.preventDefault()
          event.stopPropagation()
        }}
      >
        <div className="progress-flow" ref={flow} style={{ width: diagram.width, height: diagram.height }}>
          <ReactFlow
            {...READ_ONLY_FLOW}
            id={`progress-${plan.id}`}
            nodes={nodes}
            edges={edges}
            nodeTypes={stepNodeTypes}
            edgeTypes={linkEdgeTypes}
            onNodeClick={openStep}
            defaultViewport={{ x: 0, y: 0, zoom: 1 }}
            panOnDrag={false}
            zoomOnScroll={false}
            zoomOnPinch={false}
            preventScrolling={false}
          />
        </div>
      </div>
      <FlowChanges host={flow} plans={plans} />
      {more.left ? (
        <button type="button" className="progress-more" data-side="left" aria-label="Earlier steps" onClick={() => move(-1)}>
          <ChevronLeft aria-hidden="true" />
        </button>
      ) : null}
      {more.right ? (
        <button type="button" className="progress-more" data-side="right" aria-label="Later steps" onClick={() => move(1)}>
          <ChevronRight aria-hidden="true" />
        </button>
      ) : null}
    </div>
  )
}
