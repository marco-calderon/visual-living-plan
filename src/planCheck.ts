import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parsePlan } from './parse'
import { planNotReadyReason } from './planReady'
import { planToExpectedGraph, workflowRequirementError } from './workflow'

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
 * What `live-plan check` prints and the MCP `check_plan` tool returns. `error` is set when the plan
 * has no workflow or would not compile as MDX, the same check the watchers run before a change
 * reaches the page.
 */
export async function checkPlanFile(file: string): Promise<PlanCheck> {
  const source = await readFile(resolve(file), 'utf8')
  const plan = parsePlan(source, file)
  const workflowError = workflowRequirementError(plan) ?? (await planNotReadyReason(source))
  const workflow = workflowError ? undefined : planToExpectedGraph(plan)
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
