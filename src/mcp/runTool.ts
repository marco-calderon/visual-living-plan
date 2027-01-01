import type { CallToolResult, McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { mergePlannedExecution, type ExecutionAction, type ExecutionGraph, type ExecutionPatch, type ExecutionState } from '../execution'

const MAX_STEPS = 100
const MAX_LINKS = 300

const stepId = z.string().trim().min(1).max(120)
const side = z.enum(['top', 'right', 'bottom', 'left'])

const diagram = z.strictObject({
  nodes: z
    .array(
      z.strictObject({
        id: stepId.describe("A workflow step's id updates that step. A new id adds a step beside the plan's workflow."),
        label: z.string().min(1).max(200).optional().describe('Title of a step you add. Default: its id. A workflow step keeps its own title.'),
        detail: z.string().max(1000).optional(),
        status: z.enum(['pending', 'active', 'done', 'failed', 'blocked']).optional().describe('Default pending'),
        ref: stepId.optional().describe('Id of the plan block a click opens'),
      }),
    )
    .max(MAX_STEPS)
    .refine((nodes) => new Set(nodes.map((node) => node.id)).size === nodes.length, 'Each step needs its own id.')
    .describe('An empty list removes the steps you added'),
  edges: z
    .array(
      z.strictObject({
        from: stepId,
        to: stepId,
        label: z.string().max(200).optional(),
        fromSide: side.optional(),
        toSide: side.optional(),
      }),
    )
    .max(MAX_LINKS)
    .optional()
    .describe("Arrows between steps, the plan's own steps included"),
})

const ACTIONS: Record<'start' | 'update' | 'stop', ExecutionAction> = { start: 'start', update: 'push', stop: 'stop' }

function toGraph(given: z.infer<typeof diagram>): ExecutionGraph {
  return {
    nodes: given.nodes.map(({ ref, label, ...node }) => ({ ...node, label: label ?? node.id, ...(ref ? { planRef: ref } : {}) })),
    ...(given.edges ? { edges: given.edges } : {}),
  }
}

/** What the agent reads back: the run, and arrows that the page cannot draw because a step is missing. */
function summary(run: ExecutionState) {
  const shown = mergePlannedExecution(run.planned, run.graph)
  const ids = new Set(shown?.nodes.map((node) => node.id))
  const missing = (run.graph?.edges ?? []).filter((edge) => !ids.has(edge.from) || !ids.has(edge.to))
  return {
    ok: true,
    running: run.active,
    ...(run.step ? { step: run.step } : {}),
    steps: (shown?.nodes ?? []).map((node) => ({ id: node.id, status: node.status ?? 'pending' })),
    ...(missing.length > 0 ? { edges_not_drawn: missing.map((edge) => `${edge.from} -> ${edge.to}`) } : {}),
  }
}

/**
 * `update_run`: what the plan's own source cannot say about a run. Both servers have it. `change` makes
 * the change on that server and answers with the run after it. No `node:` imports: the Worker loads this too.
 */
export function registerRunTool(
  server: McpServer,
  plan: z.ZodString,
  attempt: (run: () => Promise<CallToolResult>) => Promise<CallToolResult>,
  change: (plan: string, action: ExecutionAction, patch: ExecutionPatch) => ExecutionState | Promise<ExecutionState>,
): void {
  server.registerTool(
    'update_run',
    {
      title: 'Update the run',
      description:
        "Draw a custom live diagram, or start or stop the run by hand. Optional: after an approval the run follows the phase statuses in the plan. update changes the diagram and the current step, and leaves the run on or off. start turns the run on, which locks answers, comments, and verdicts on the page. stop turns it off and keeps the last diagram; the plan does not start the run again until the next approval. A field you leave out keeps its value, and a graph replaces the last graph you sent. Remove steps you added when they are no longer true: one left failed or active also counts in the next run. A workflow step never moves back, so to show one failed or blocked, set its phase status in the plan. The run ends by itself when every step is done or one failed.",
      inputSchema: z.strictObject({
        plan,
        action: z.enum(['start', 'update', 'stop']),
        step: z.string().min(1).max(200).optional().describe('What you do now, in a few words'),
        detail: z.string().min(1).max(1000).optional(),
        graph: diagram.optional().describe("Steps to draw over the plan's workflow"),
      }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    ({ plan: target, action, step, detail, graph }) =>
      attempt(async () => {
        const run = await change(target, ACTIONS[action], { step, detail, ...(graph ? { graph: toGraph(graph) } : {}) })
        return { content: [{ type: 'text', text: JSON.stringify(summary(run), null, 2) }] }
      }),
  )
}
