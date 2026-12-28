import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { PLAN_FORMAT } from '../planFormat.generated'
import type { ProjectList } from '../planProject'
import { projectsNote } from './projectTools'

/** What `serve_plan` answers for a plan that does not pass the check. Nothing was published. */
export function notServed(problem: string): string {
  return `The plan was not served. Fix this, then call serve_plan again: ${problem}`
}

/**
 * `plan_format`: the plan format reference and an example plan. Both servers have it, so an agent
 * connected only through MCP (a Claude connector, a cloud agent) can write a plan without the
 * live-plan skill. It adds the projects in use, when there are any. No `node:` imports: the Worker loads this too.
 */
export function registerPlanFormatTool(server: McpServer, projects: () => ProjectList | Promise<ProjectList>, failed: (error: unknown) => void): void {
  server.registerTool(
    'plan_format',
    {
      title: 'Plan format',
      description:
        'How to write a plan: the .plan.md format, every component (phase, choice, form, questions, approve, checklist, workflow, tables, document blocks), an example plan, and the projects in use on the dashboard. Read it before you write your first plan.',
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      let note: string | null = null
      try {
        note = projectsNote(await projects())
      } catch (error) {
        // The format is what was asked for. It is complete without the projects.
        failed(error)
      }
      return { content: [{ type: 'text', text: PLAN_FORMAT }, ...(note ? [{ type: 'text' as const, text: note }] : [])] }
    },
  )
}
