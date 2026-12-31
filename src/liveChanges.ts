import { openQuestions } from './dashboard'
import type { PlanStep, ProgressPlan } from './planSteps'

/** What a live change did to one plan. Only a plan that a person should look at has one. */
export type PlanChange = {
  /** It was not in the list before. */
  added: boolean
  /** The steps that came in, or whose icon is another one now. */
  steps: Set<string>
}

/** What a step's icon shows. */
const face = (plan: ProgressPlan, step: PlanStep) => (plan.status === 'running' && step.asks && step.status !== 'done' ? 'asks' : step.status)

/** Compares two lists of plans. A plan that only moved, or has only a new name or time, is not changed. */
export function planChanges(before: ProgressPlan[], after: ProgressPlan[]): Map<string, PlanChange> {
  const old = new Map(before.map((plan) => [plan.id, plan]))
  const changes = new Map<string, PlanChange>()
  for (const plan of after) {
    const last = old.get(plan.id)
    if (last === plan) continue
    if (!last) {
      changes.set(plan.id, { added: true, steps: new Set() })
      continue
    }
    const faces = new Map(last.steps?.nodes.map((step) => [step.id, face(last, step)]))
    // Steps that are read for the first time are no news.
    const steps = new Set(last.steps ? plan.steps?.nodes.filter((step) => faces.get(step.id) !== face(plan, step)).map((step) => step.id) : [])
    if (steps.size > 0 || last.status !== plan.status || openQuestions(plan) > openQuestions(last)) changes.set(plan.id, { added: false, steps })
  }
  return changes
}
