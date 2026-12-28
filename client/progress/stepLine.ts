import { planActivity } from '../../src/dashboard.ts'
import type { PlanStep, PlanSteps, ProgressPlan } from '../../src/planSteps.ts'

/** Links that go forward. A link that returns to an earlier step, or to itself, is left out. */
export function forwardLinks({ nodes, links }: PlanSteps): Map<string, string[]> {
  const next = new Map<string, string[]>(nodes.map((node) => [node.id, []]))
  for (const link of links) next.get(link.from)?.push(link.to)
  const state = new Map<string, 'open' | 'closed'>()
  const forward = new Map<string, string[]>()
  const visit = (id: string) => {
    state.set(id, 'open')
    const kept: string[] = []
    for (const target of next.get(id) ?? []) {
      if (state.get(target) === 'open') continue
      kept.push(target)
      if (!state.has(target)) visit(target)
    }
    forward.set(id, kept)
    state.set(id, 'closed')
  }
  for (const node of nodes) if (!state.has(node.id)) visit(node.id)
  return forward
}

/**
 * The steps from first to last. Steps that can run at the same time share a column. A step with no
 * link to the others comes after them, in a column of its own.
 */
export function stepColumns(steps: PlanSteps): PlanStep[][] {
  const forward = forwardLinks(steps)
  const column = new Map<string, number>()
  const waitsOn = new Map<string, number>(steps.nodes.map((node) => [node.id, 0]))
  for (const targets of forward.values()) for (const target of targets) waitsOn.set(target, (waitsOn.get(target) ?? 0) + 1)
  const linked = new Set<string>()
  for (const [from, targets] of forward) {
    if (targets.length > 0) linked.add(from)
    for (const target of targets) linked.add(target)
  }
  const ready = steps.nodes.filter((node) => linked.has(node.id) && waitsOn.get(node.id) === 0).map((node) => node.id)
  for (let index = 0; index < ready.length; index += 1) {
    const id = ready[index]!
    const at = column.get(id) ?? 0
    column.set(id, at)
    for (const target of forward.get(id) ?? []) {
      column.set(target, Math.max(column.get(target) ?? 0, at + 1))
      const left = (waitsOn.get(target) ?? 1) - 1
      waitsOn.set(target, left)
      if (left === 0) ready.push(target)
    }
  }
  let last = Math.max(-1, ...column.values())
  for (const node of steps.nodes) if (!linked.has(node.id)) column.set(node.id, (last += 1))
  const columns: PlanStep[][] = Array.from({ length: last + 1 }, () => [])
  for (const node of steps.nodes) columns[column.get(node.id) ?? 0]!.push(node)
  return columns
}

/** A step waits on the person only while its plan is open. */
export function stepAsks(step: PlanStep, open: boolean): boolean {
  return open && step.asks === true && step.status !== 'done'
}

/** The step a reader looks for first: the one at work, then one that stopped, then a question, then the next one. */
export function currentStep(steps: PlanSteps, open: boolean): PlanStep | undefined {
  const inOrder = stepColumns(steps).flat()
  return (
    inOrder.find((step) => step.status === 'active') ??
    inOrder.find((step) => step.status === 'failed' || step.status === 'blocked') ??
    inOrder.find((step) => stepAsks(step, open)) ??
    inOrder.find((step) => step.status === 'pending')
  )
}

/** Where a plan is, as a lead and a step: "Next" and "Test on a real trail". */
export function nowText(plan: ProgressPlan, steps: PlanSteps): { lead: string; step?: string } {
  const activity = planActivity(plan)
  const open = activity === 'active' || activity === 'idle'
  const step = currentStep(steps, open)
  if (!step) return { lead: 'All steps are done' }
  if (!open || step.status === 'failed' || step.status === 'blocked') return { lead: 'Stopped at', step: step.label }
  if (step.status === 'active') return { lead: 'Now', step: step.label }
  return { lead: stepAsks(step, open) ? 'Waiting for you' : 'Next', step: step.label }
}

export function stepsDone(steps: PlanSteps): number {
  return steps.nodes.filter((step) => step.status === 'done').length
}
