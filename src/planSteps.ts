import { mergePlannedExecution, type ExecutionNodeStatus, type ExecutionPortSide, type ExecutionState } from './execution'
// Not ./workflow: its layout needs ELK, which a Worker cannot load. The page places the steps.
import { buildExpectedGraph } from './expectedWorkflow'
import type { DashboardRow } from './dashboard'
import type { PlanDocument } from './types'

/** One step of a plan as the Progress page draws it. */
export type PlanStep = {
  id: string
  label: string
  detail?: string
  status: ExecutionNodeStatus
  /** The plan block the step opens. */
  ref?: string
  /** The step is a question or an approval that the person has not answered. */
  asks?: true
}

export type PlanStepLink = { from: string; to: string; label?: string; fromSide?: ExecutionPortSide; toSide?: ExecutionPortSide }

/** A small copy of a plan's workflow. It is saved beside the plan's progress, so a list of plans needs no plan source. */
export type PlanSteps = { nodes: PlanStep[]; links: PlanStepLink[] }

/** A plan on the Progress page. `steps` is null when they were never saved. */
export type ProgressPlan = DashboardRow & { steps: PlanSteps | null }

export type ProgressPayload = {
  plans: ProgressPlan[]
  /** Plans whose steps are not measured yet. The next read measures more of them. */
  measuring: number
}

export const NO_STEPS: PlanSteps = { nodes: [], links: [] }

/** Finished plans stay on the page this long. */
export const FINISHED_PLANS_MS = 30 * 24 * 60 * 60_000

/** The saved copy stays small whatever the plan holds. */
export const STEP_LIMIT = 120
const LINK_LIMIT = 240
const LABEL_LIMIT = 160
const ID_LIMIT = 200

const STATUSES: ReadonlySet<unknown> = new Set<ExecutionNodeStatus>(['pending', 'active', 'done', 'failed', 'blocked'])
const SIDES: ReadonlySet<unknown> = new Set<ExecutionPortSide>(['top', 'right', 'bottom', 'left'])

function text(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined
  const line = value.trim()
  return line.length > LABEL_LIMIT ? `${line.slice(0, LABEL_LIMIT - 1).replace(/[\uD800-\uDBFF]$/, '')}…` : line
}

function side(value: unknown): ExecutionPortSide | undefined {
  return SIDES.has(value) ? (value as ExecutionPortSide) : undefined
}

/** The plan's steps and their state: the same graph the plan page's Workflow tab shows. */
export function measureSteps(plan: PlanDocument, answered: Iterable<string>, execution?: ExecutionState): PlanSteps {
  const answeredIds = new Set(answered)
  const graph = mergePlannedExecution(buildExpectedGraph(plan, undefined, answeredIds), execution?.graph)
  if (!graph) return NO_STEPS
  const open = new Set(plan.interactionIds.filter((id) => !answeredIds.has(id)))
  return readSteps({
    nodes: graph.nodes.map((node) => ({
      id: node.id,
      label: node.label,
      detail: node.detail,
      status: node.status,
      ref: node.planRef,
      asks: node.status !== 'done' && node.planRef !== undefined && open.has(node.planRef),
    })),
    links: graph.edges ?? [],
  }) ?? NO_STEPS
}

/** The valid steps in an untrusted object, such as a stored row. Null when there are none saved. */
export function readSteps(value: unknown): PlanSteps | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as { nodes?: unknown; links?: unknown }
  if (!Array.isArray(raw.nodes)) return null
  const nodes = new Map<string, PlanStep>()
  // An id only joins the links to their steps here, so a very long one gets a short name.
  const shortId = (id: string, index: number) => (id.length > ID_LIMIT ? `step-${index}-${id.slice(0, 40)}` : id)
  for (const entry of raw.nodes as Array<Record<string, unknown> | null>) {
    if (nodes.size >= STEP_LIMIT) break
    if (!entry || typeof entry.id !== 'string' || !entry.id || nodes.has(entry.id)) continue
    const detail = text(entry.detail)
    const id = shortId(entry.id, nodes.size)
    nodes.set(entry.id, {
      id,
      label: text(entry.label) ?? text(id) ?? id,
      ...(detail ? { detail } : {}),
      status: STATUSES.has(entry.status) ? (entry.status as ExecutionNodeStatus) : 'pending',
      ...(typeof entry.ref === 'string' && entry.ref && entry.ref.length <= ID_LIMIT ? { ref: entry.ref } : {}),
      ...(entry.asks === true ? { asks: true as const } : {}),
    })
  }
  const links: PlanStepLink[] = []
  for (const entry of (Array.isArray(raw.links) ? raw.links : []) as Array<Record<string, unknown> | null>) {
    if (links.length >= LINK_LIMIT) break
    if (!entry || typeof entry.from !== 'string' || typeof entry.to !== 'string') continue
    const from = nodes.get(entry.from)?.id
    const to = nodes.get(entry.to)?.id
    if (!from || !to) continue
    const label = text(entry.label)
    const fromSide = side(entry.fromSide)
    const toSide = side(entry.toSide)
    links.push({
      from,
      to,
      ...(label ? { label } : {}),
      ...(fromSide ? { fromSide } : {}),
      ...(toSide ? { toSide } : {}),
    })
  }
  return { nodes: [...nodes.values()], links }
}
