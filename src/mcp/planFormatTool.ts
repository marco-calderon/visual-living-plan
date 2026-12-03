import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { PLAN_FORMAT } from '../planFormat.generated'

/**
 * `plan_format`: the plan format reference and an example plan. Both servers have it, so an agent
 * connected only through MCP (a Claude connector, a cloud agent) can write a plan without the
 * live-plan skill. No `node:` imports: the Worker loads this too.
 */
export function registerPlanFormatTool(server: McpServer): void {
  server.registerTool(
    'plan_format',
    {
      title: 'Plan format',
      description:
        'How to write a plan: the .plan.md format, every component (phase, choice, form, questions, approve, checklist, workflow, tables, document blocks), and an example plan. Read it before you write your first plan.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => ({ content: [{ type: 'text', text: PLAN_FORMAT }] }),
  )
}
