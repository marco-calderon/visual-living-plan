import { parsePlan } from './parse'
import { planNotReadyReason } from './planReady'
import { buildExpectedGraph, workflowRequirementError } from './expectedWorkflow'

export type PlanCheck = {
  title: string
  summary?: string
  agent?: string
  blocks: string[]
  interactionIds: string[]
  workflow: { title?: string; nodes: Array<{ id: string; planRef?: string; status?: string }> } | null
  error?: string
}

/**
 * What `live-plan check` prints and what the MCP `serve_plan` tool checks before it publishes. `error` is set when the plan
 * has no workflow or would not compile as MDX, the same check the watchers run before a change
 * reaches the page. No file access, so the hosted Worker runs it on the source an agent sends.
 */
export async function checkPlanSource(source: string, name?: string): Promise<PlanCheck> {
  const plan = parsePlan(source, name)
  const workflowError = workflowRequirementError(plan) ?? (await planNotReadyReason(source))
  // No layout: only the step ids are reported, and the layout engine cannot run on the hosted Worker.
  const workflow = workflowError ? undefined : buildExpectedGraph(plan)
  return {
    title: plan.title,
    summary: plan.summary,
    agent: plan.agent,
    blocks: plan.blocks.map((block) => block.type),
    interactionIds: plan.interactionIds,
    workflow: workflow
      ? {
          title: workflow.title,
          nodes: workflow.nodes.map((node) => ({ id: node.id, planRef: node.planRef, status: node.status })),
        }
      : null,
    ...(workflowError ? { error: workflowError } : {}),
  }
}
