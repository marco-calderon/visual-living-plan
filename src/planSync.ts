import { buildDashboard, listedFrom, periodRange, usedSince, type DashboardPeriod, type DashboardRange, type DashboardSummary } from './dashboard'
import { inProjects, listProjects, type ProjectSummary } from './planProject'
import { looksRenamed, withLook, type ProjectLook, type ProjectLooks } from './projectLook'
import type { ProgressPlan } from './planSteps'

/** What `GET /api/account/changes` answers. */
export type PlanChanges = {
  account: string
  /** The number of the account's last change. The next read asks for what came after it. */
  seq: number
  /** True when `plans` is every plan of the account, not only the changed ones. */
  full: boolean
  plans: ProgressPlan[]
  /** Every plan an agent holds now. */
  agents: string[]
  /** Plans deleted since the last read. */
  removed: string[]
  /** Projects the person made. They stay without a plan. */
  created: string[]
  /** The colors and icons of projects. A host from before 2.64 does not send them. */
  looks?: ProjectLooks
  /** Plans whose steps are not measured yet. */
  measuring: number
}

/** The one copy of the account's plans a device keeps. The dashboard reads it. */
export type PlanCopy = Pick<PlanChanges, 'account' | 'seq' | 'plans' | 'created' | 'looks' | 'measuring'> & {
  /** When every plan was last read. */
  fullAt: number
  /** The local service counts these itself. It knows every run of a plan, and `plans` has the last one. */
  projects?: ProjectSummary[]
}

export type DashboardView = { plans: ProgressPlan[]; summary: DashboardSummary; projects: ProjectSummary[] }

/** Every plan is read again once a day, so a copy that went wrong does not stay wrong. */
export const FULL_READ_MS = 24 * 60 * 60_000

export function changesPath(copy: PlanCopy | null, now: number): string {
  // While plans are measured, each read is a full one: it measures the next ones.
  if (!copy || copy.measuring > 0 || now - copy.fullAt >= FULL_READ_MS) return '/api/account/changes'
  return `/api/account/changes?${new URLSearchParams({ account: copy.account, after: String(copy.seq) })}`
}

export function applyChanges(copy: PlanCopy | null, changes: PlanChanges, now: number): PlanCopy {
  const { account, seq, created, looks, measuring } = changes
  if (changes.full || !copy || copy.account !== account) return { account, seq, created, looks, measuring, plans: changes.plans, fullAt: now }
  const gone = new Set([...changes.removed, ...changes.plans.map((plan) => plan.id)])
  const kept = gone.size > 0 ? copy.plans.filter((plan) => !gone.has(plan.id)) : copy.plans
  const agents = new Set(changes.agents)
  const plans = [...kept, ...changes.plans].map((plan) => {
    const agentConnected = agents.has(plan.id)
    return Boolean(plan.agentConnected) === agentConnected ? plan : { ...plan, agentConnected }
  })
  return { account, seq, created, looks, measuring, plans, fullAt: copy.fullAt }
}

/** A stored copy, or null for anything else. */
export function readPlanCopy(value: unknown): PlanCopy | null {
  const copy = value as Partial<PlanCopy> | null | undefined
  return copy && typeof copy.account === 'string' && typeof copy.seq === 'number' && Array.isArray(copy.plans) && Array.isArray(copy.created)
    ? (copy as PlanCopy)
    : null
}

/** An open plan's time goes on after the server answered. */
function plansNow(copy: PlanCopy, now: number): ProgressPlan[] {
  return copy.plans.map((plan) => (plan.status === 'running' ? { ...plan, durationMs: Math.max(0, now - plan.startedAt) } : plan))
}

/**
 * The dashboard: open plans and those that finished lately, whatever the period, and the activity
 * numbers of one period in this device's time zone. The numbers count the listed plans, each once, as the filter
 * does. `chosen` has the keys of the chosen projects, and is empty for all of them.
 */
export function dashboardOf(copy: PlanCopy, range: DashboardRange, now = Date.now(), chosen: string[] = []): DashboardView {
  const from = listedFrom(now)
  const plans = plansNow(copy, now)
    .filter((plan) => plan.endedAt == null || plan.endedAt >= from)
    .sort((left, right) => right.startedAt - left.startedAt)
  const listed = () =>
    listProjects(
      copy.plans.map((plan) => ({ id: plan.id, project: plan.project ?? null, usedAt: Math.max(plan.startedAt, plan.lastActiveAt ?? 0) })),
      copy.created,
    ).projects
  return {
    plans,
    summary: buildDashboard(inProjects(plans, chosen), range, now).summary,
    projects: copy.projects ?? listed(),
  }
}

/** The listed plans of each period, by when each was last used in this device's time zone. */
export function plansByRange(plans: ProgressPlan[], now = Date.now()): Record<DashboardRange, ProgressPlan[]> {
  const used = (period: DashboardPeriod) => {
    const { from } = periodRange(period, now)
    return plans.filter((plan) => usedSince(plan, from, now))
  }
  return { all: plans, day: used('day'), week: used('week'), month: used('month') }
}

const same = (left: string | null | undefined, right: string) => (left ?? '').toLowerCase() === right.toLowerCase()

/**
 * How the copy looks after the person changes something, until the next read confirms it. These are
 * not saved on the device. The local service's own list of projects is old then, so `dashboardOf`
 * counts them from the plans.
 */
export function withPlansMoved(copy: PlanCopy, ids: string[], project: string | null): PlanCopy {
  return { ...copy, projects: undefined, plans: copy.plans.map((plan) => (ids.includes(plan.id) ? { ...plan, project } : plan)) }
}

/** `name` null removes the project from its plans. `look` is the one the project got with its new name. */
export function withProjectRenamed(copy: PlanCopy, project: string, name: string | null, look?: ProjectLook): PlanCopy {
  const merged = name !== null && !same(name, project) && (copy.created.some((made) => same(made, name)) || copy.plans.some((plan) => same(plan.project, name)))
  const created = copy.created.filter((made) => !same(made, project))
  const keeps = name !== null && created.length < copy.created.length && !created.some((made) => same(made, name))
  return {
    ...copy,
    projects: undefined,
    plans: copy.plans.map((plan) => (same(plan.project, project) ? { ...plan, project: name } : plan)),
    created: keeps ? [...created, name] : created,
    looks: looksRenamed(copy.looks ?? {}, project, name, merged, look),
  }
}

export function withProjectCreated(copy: PlanCopy, name: string, look?: ProjectLook): PlanCopy {
  return { ...copy, projects: undefined, created: [...copy.created, name], looks: look ? withLook(copy.looks ?? {}, name, look) : copy.looks }
}

export function withProjectLook(copy: PlanCopy, project: string, look: ProjectLook): PlanCopy {
  return { ...copy, looks: withLook(copy.looks ?? {}, project, look) }
}

export function withoutPlan(copy: PlanCopy, id: string): PlanCopy {
  return { ...copy, projects: undefined, plans: copy.plans.filter((plan) => plan.id !== id) }
}
