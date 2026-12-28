import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { ProjectList, ProjectRenames } from '../planProject'

/** The most names an answer lists beside its own result. `list_projects` gives all. */
const NAMES_SHOWN = 50

/** The projects in use, and the renames that apply to names agents write. */
export type ProjectsInUse = ProjectList & { renames: ProjectRenames }

const names = (list: ProjectList) => list.projects.slice(0, NAMES_SHOWN).map((project) => project.name)

/** `list_projects`: the projects in use on the dashboard. Both servers have it. No `node:` imports: the Worker loads this too. */
export function registerListProjectsTool(server: McpServer, read: () => ProjectList | Promise<ProjectList>, failed: (error: unknown) => void): void {
  server.registerTool(
    'list_projects',
    {
      title: 'List projects',
      description:
        "The projects on the person's dashboard, with how many plans each has and when it was last used. One without plans was created by the person and waits for its first plan. Use one of these names as `project` in a plan's frontmatter when the plan belongs to it.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      try {
        const list = await read()
        const projects = list.projects.map((project) => ({
          name: project.name,
          plans: project.plans,
          last_used: project.lastUsedAt === null ? null : new Date(project.lastUsedAt).toISOString(),
        }))
        return { content: [{ type: 'text', text: JSON.stringify({ projects, plans_without_project: list.loose }, null, 2) }] }
      } catch (error) {
        failed(error)
        return { content: [{ type: 'text', text: 'The projects could not be read. Try again.' }], isError: true }
      }
    },
  )
}

/** What `plan_format` adds about projects. Null when there are none yet. */
export function projectsNote(list: ProjectList): string | null {
  if (list.projects.length === 0) return null
  return `Projects on this person's dashboard: ${JSON.stringify(names(list))}. When the plan belongs to one of them, write exactly that name as \`project\`.`
}

/**
 * What `serve_plan` adds about the project, so agents do not spell one project two ways. `before`
 * is what was in use before this plan was published, so a new project is pointed out once. Nothing
 * when the person chose the plan's project.
 */
export function projectHint(plan: { named: string | null; chosen: boolean }, before: ProjectsInUse): { project_hint?: string; projects?: string[] } {
  if (plan.chosen) return {}
  const projects = names(before)
  const listed = projects.length > 0 ? { projects } : {}
  if (!plan.named) {
    return {
      project_hint:
        'This plan names no project. Add `project: <name>` to its frontmatter the next time you publish it, with the repository or product name, so the dashboard groups it.' +
        (projects.length > 0 ? ' Use a name from projects when one fits.' : ''),
      ...listed,
    }
  }
  const key = plan.named.toLowerCase()
  const now = before.renames.get(key)
  if (now && now.toLowerCase() !== key) {
    return { project_hint: `The person renamed the project “${plan.named}” to “${now}”, and the plan is listed there. Write “${now}” as \`project\` from now on.` }
  }
  if (projects.length === 0 || before.projects.some((project) => project.name.toLowerCase() === key)) return {}
  return {
    project_hint: `“${plan.named}” is a new project on the dashboard. If the plan belongs to one in projects, write that name in its frontmatter and publish it again.`,
    ...listed,
  }
}
