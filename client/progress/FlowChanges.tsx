import { useContext, useEffect, useLayoutEffect, useMemo, useState, type RefObject } from 'react'
import { planChanges } from '../../src/liveChanges.ts'
import type { ProgressPlan } from '../../src/planSteps.ts'
import { BeforeCommit } from '../BeforeCommit.tsx'
import { FlowMotion, type FlowSection } from './flowMotion.ts'
import { LiveContext } from './LiveContext.ts'

const NO_SECTIONS: FlowSection[] = []

/**
 * Moves the diagrams in `host` when a live change comes in. `place` is what else decides where things
 * are, such as the size of the window: with another one, nothing moves.
 */
export function FlowChanges({
  host,
  plans,
  place,
  sections = NO_SECTIONS,
  moveView = false,
}: {
  host: RefObject<HTMLElement | null>
  plans: ProgressPlan[]
  place?: unknown
  sections?: FlowSection[]
  /** Nobody chose the view, so it follows the content. */
  moveView?: boolean
}) {
  const live = useContext(LiveContext)
  const [motion] = useState(() => new FlowMotion())
  /** What decides where the cards and lines are. A read that changes neither it nor a step lets a movement go on. */
  const shape = useMemo(() => JSON.stringify([sections, plans.map(({ id, steps }) => [id, steps?.nodes.map((step) => step.id), steps?.links])]), [plans, sections])
  const value = useMemo(() => ({ plans, shape, place, live }), [plans, shape, place, live])

  // The zoom buttons and the keyboard choose a view too, and they move the canvas themselves.
  useLayoutEffect(() => {
    if (!moveView) motion.end()
  }, [motion, moveView])

  // A touch of the diagram ends the movement: the person moves it now.
  useEffect(() => {
    const box = host.current
    if (!box) return
    const end = () => motion.end()
    const listen = { capture: true, passive: true }
    box.addEventListener('pointerdown', end, listen)
    box.addEventListener('wheel', end, listen)
    return () => {
      box.removeEventListener('pointerdown', end, listen)
      box.removeEventListener('wheel', end, listen)
      motion.end()
    }
  }, [host, motion])

  return (
    <BeforeCommit
      value={value}
      before={(last, next) => {
        if (!host.current) return null
        if (!last.live || !next.live || last.place !== next.place) {
          motion.end()
          return null
        }
        const changes = planChanges(last.plans, next.plans)
        return changes.size === 0 && last.shape === next.shape ? null : motion.before(host.current, changes)
      }}
      after={(picture) => host.current && motion.after(host.current, picture, sections, moveView)}
    />
  )
}
