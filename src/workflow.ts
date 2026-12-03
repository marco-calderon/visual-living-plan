import type { ExecutionGraph, ExecutionState } from './execution'
import { buildExpectedGraph, workflowRequirementError } from './expectedWorkflow'
import { layoutWorkflowNodes } from './layoutGraph'
import type { PlanBlock, PlanDocument } from './types'

export { workflowRequirementError }

export function blockPlanLabel(block: PlanBlock): string | undefined {
  switch (block.type) {
    case 'phase':
      return block.title
    case 'choice':
    case 'approve':
    case 'form':
      return block.prompt
    case 'questions':
      return block.prompt ?? 'Questions'
    case 'checklist':
      return block.title ?? 'Checklist'
    case 'callout':
      return block.title ?? block.kind
    case 'workflow':
      return block.title ?? 'Workflow'
    case 'markdown':
      return undefined
  }
}

/** A plan must name its execution path with a workflow block. */
/** Expected execution diagram for a plan, available before a live run starts. `answered` marks answered interaction steps done. */
export function planToExpectedGraph(plan: PlanDocument, answered: Iterable<string> = []): ExecutionGraph | undefined {
  return buildExpectedGraph(plan, (nodes, edges) => layoutWorkflowNodes(nodes, edges), answered)
}

export function withPlannedWorkflow(
  execution: ExecutionState,
  plan: PlanDocument,
  answered: Iterable<string> = [],
): ExecutionState {
  return {
    ...execution,
    planned: planToExpectedGraph(plan, answered),
  }
}
