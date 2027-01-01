import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { lastUsedAt, listedFrom, openQuestions, usedSince } from '../dashboard'
import { inProjects, listProjects, projectName } from '../planProject'
import type { ProgressPlan } from '../planSteps'
import { lookOf, type ProjectLooks } from '../projectLook'
import { nowText, stepAsks, stepColumns, stepsDone } from '../stepLine'

export const DEFAULT_PLANS = 30
export const MAX_PLANS = 100

/** The account's plans, each with its steps, and the looks of its projects. Deleted plans are not in it. */
export type PlansRead = { plans: ProgressPlan[]; looks: ProjectLooks }

export type PlansAsked = { since?: number; project?: string; limit?: number }

const isOpen = (plan: ProgressPlan) => plan.status === 'running'

/** An open plan that has an unanswered question. */
const waits = (plan: ProgressPlan) => openQuestions(plan) > 0

/** Open plans at work or waiting for the person are listed also when nobody used them since then. */
const needsEyes = (plan: ProgressPlan) => isOpen(plan) && (waits(plan) || Boolean(plan.steps?.nodes.some((step) => step.status === 'active')))

function shownPlan(plan: ProgressPlan, project: string | null, now: number) {
  const steps = plan.steps?.nodes.length ? plan.steps : null
  const at = steps ? nowText(plan, steps) : null
  return {
    id: plan.id,
    title: plan.title || 'Untitled plan',
    project,
    url: plan.url || null,
    open: isOpen(plan),
    last_used: new Date(lastUsedAt(plan, now)).toISOString(),
    // Without steps the dashboard counts the phases.
    steps_done: steps ? stepsDone(steps) : plan.phaseDone,
    steps_total: steps ? steps.nodes.length : plan.phaseTotal,
    open_questions: openQuestions(plan),
    lead: at?.lead ?? null,
    step: at?.step ?? null,
    steps: plan.steps
      ? stepColumns(plan.steps)
          .flat()
          .map((step) => ({ label: step.label, status: step.status, asks: stepAsks(step, isOpen(plan)) }))
      : null,
  }
}

/** What `list_plans` answers. Without `since` it has the plans the dashboard lists under All. */
export function plansAnswer({ plans, looks }: PlansRead, { since, project, limit = DEFAULT_PLANS }: PlansAsked, now = Date.now()) {
  const inTime = plans.filter((plan) =>
    since === undefined ? plan.endedAt == null || plan.endedAt >= listedFrom(now) : usedSince(plan, since, now) || needsEyes(plan),
  )
  const name = project === undefined ? undefined : projectName(project)
  const found = (name === undefined ? inTime : name === null ? [] : inProjects(inTime, [name.toLowerCase()])).sort(
    (left, right) => Number(waits(right)) - Number(waits(left)) || lastUsedAt(right, now) - lastUsedAt(left, now),
  )
  const shown = found.slice(0, limit)
  // Plans can spell one project in several ways. The answer has one spelling, as a section of the dashboard does.
  const listed = listProjects(plans.map((plan) => ({ id: plan.id, project: plan.project ?? null, usedAt: lastUsedAt(plan, now) }))).projects
  const names = new Map(listed.map((each) => [each.name.toLowerCase(), each.name]))
  const nameOf = (plan: ProgressPlan) => (plan.project ? (names.get(plan.project.toLowerCase()) ?? plan.project) : null)
  const projects = [...new Set(shown.map(nameOf))].filter((each) => each !== null)
  return {
    projects: projects.map((each) => ({ name: each, ...lookOf(looks, each) })),
    plans: shown.map((plan) => shownPlan(plan, nameOf(plan), now)),
    left_out: found.length - shown.length,
  }
}

/** `list_plans`: the plans and their steps, as the dashboard shows them. Both servers have it. No `node:` imports: the Worker loads this too. */
export function registerListPlansTool(server: McpServer, read: (since?: number) => PlansRead | Promise<PlansRead>, failed: (error: unknown) => void): void {
  server.registerTool(
    'list_plans',
    {
      title: 'List plans',
      description:
        "The plans on the person's dashboard with their steps, to show what is on now. Plans that wait for the person come first, then the last used. " +
        'With since, the plans used at or after that time, and every open plan that has an active step or waits for the person. Without it, open plans and those that finished in the last 30 days. ' +
        'lead and step are the line under the steps, such as "Waiting for you" and the step\'s name. steps is null when a plan\'s steps are not saved. left_out counts the plans over the limit. ' +
        'projects has the color and icon of each project in the answer.',
      inputSchema: z.object({
        since: z.iso
          .datetime({ offset: true, error: 'since must be an ISO time with a time zone, such as 2027-01-01T08:00:00Z or 2027-01-01T00:00:00-08:00' })
          .optional()
          .describe("An ISO time with a time zone, such as the start of the person's day"),
        project: z.string().min(1).max(200).optional().describe('Only the plans of this project. Capitals do not matter.'),
        limit: z.number().int().min(1).max(MAX_PLANS).optional().describe(`The most plans to return. Default ${DEFAULT_PLANS}.`),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ since, project, limit }) => {
      try {
        const from = since === undefined ? undefined : Date.parse(since)
        return { content: [{ type: 'text', text: JSON.stringify(plansAnswer(await read(from), { since: from, project, limit })) }] }
      } catch (error) {
        failed(error)
        return { content: [{ type: 'text', text: 'The plans could not be read. Try again.' }], isError: true }
      }
    },
  )
}
