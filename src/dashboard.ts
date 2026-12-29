import type { PlanRecord } from './processRecord'

export type DashboardPeriod = 'day' | 'week' | 'month'

/** What the dashboard page can show: one period, or every plan it lists. */
export type DashboardRange = DashboardPeriod | 'all'

/** Finished plans stay in the dashboard's list this long. */
export const FINISHED_PLANS_MS = 30 * 24 * 60 * 60_000

export type DashboardSummary = {
  period: DashboardRange
  label: string
  from: number
  to: number
  /** Plans used in the period: active, idle, executed, and interrupted add up to it. */
  plans: number
  started: number
  /** Every plan open now, including the ones last used before the period. */
  running: number
  /** Open plans with an agent connected. */
  active: number
  /** Open plans used in the period with no agent connected. */
  idle: number
  executed: number
  interrupted: number
  filesModified: number
  durationMs: number
  folders: number
  /** Questions every open plan still waits on the person to answer. */
  questions: number
  /** Open plans with at least one question waiting. */
  waiting: number
  /** Phases done and planned, summed over the period's plans. */
  phaseDone: number
  phaseTotal: number
  /** Questions answered and asked, summed over the period's plans. */
  interactionDone: number
  interactionTotal: number
}

export type DashboardPayload = {
  summary: DashboardSummary
  /** The period's plans, then the open plans last used before it, marked `earlier`. */
  plans: DashboardRow[]
}

/** `earlier`: still open, but last used before the period, so the period's counts leave it out. */
export type DashboardRow = PlanRecord & { earlier?: boolean }

/**
 * What a dashboard row shows for a plan:
 *
 * - `active`: the plan is open and an agent is connected to it.
 * - `idle`: the plan is open, and no agent is waiting on it.
 * - `executed` and `interrupted`: the run is over.
 */
export type PlanActivity = 'active' | 'idle' | 'executed' | 'interrupted'

export function planActivity(plan: { status: string; agentConnected?: boolean | null }): PlanActivity {
  if (plan.status === 'executed' || plan.status === 'interrupted') return plan.status
  return plan.agentConnected ? 'active' : 'idle'
}

/**
 * Questions an open plan still waits on the person to answer: choices, forms, questions, and
 * approvals without a response. A finished run waits on nobody. The local service counts them as
 * `pendingCount`; the hosted host keeps only the answer counts, so both are read.
 */
export function openQuestions(plan: {
  status: string
  pendingCount?: number | null
  interactionTotal?: number | null
  interactionDone?: number | null
}): number {
  if (plan.status !== 'running') return 0
  const pending = Number(plan.pendingCount) || 0
  const unanswered = (Number(plan.interactionTotal) || 0) - (Number(plan.interactionDone) || 0)
  return Math.max(0, pending, unanswered)
}

function sum(plans: PlanRecord[], read: (plan: PlanRecord) => number): number {
  return plans.reduce((total, plan) => total + Math.max(0, Number(read(plan)) || 0), 0)
}

export function parsePeriod(value: unknown): DashboardPeriod | null {
  if (value === 'day' || value === 'week' || value === 'month') return value
  return null
}

/** The IANA time zone when this runtime knows it, else undefined. */
export function parseTimeZone(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value) return undefined
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value })
    return value
  } catch {
    return undefined
  }
}

/** The zone's wall clock at `ms`, written as if it were UTC. */
function wallClock(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(ms))
  const read = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  return Date.UTC(read('year'), read('month') - 1, read('day'), read('hour'), read('minute'), read('second'))
}

/** When the period containing `now` began in this time zone. */
function zonedStart(period: DashboardPeriod, now: number, timeZone: string): number {
  const start = new Date(wallClock(now, timeZone))
  start.setUTCHours(0, 0, 0, 0)
  if (period === 'week') start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7))
  if (period === 'month') start.setUTCDate(1)
  const midnight = start.getTime()
  // The offset can differ between now and then, so read it again at the first estimate.
  const estimate = midnight - (wallClock(midnight, timeZone) - midnight)
  return midnight - (wallClock(estimate, timeZone) - estimate)
}

const PERIOD_LABEL: Record<DashboardRange, string> = { all: 'All plans', day: 'Today', week: 'This week', month: 'This month' }

/**
 * Calendar window ending at `now`. Week starts Monday. Days are the runtime's own unless a time zone
 * is given: the hosted Worker runs in UTC, so the page sends the person's zone. `all` has no start.
 */
export function periodRange(period: DashboardRange, now: number, timeZone?: string): { from: number; to: number; label: string } {
  if (period === 'all') return { from: 0, to: now, label: PERIOD_LABEL[period] }
  if (timeZone) return { from: zonedStart(period, now, timeZone), to: now, label: PERIOD_LABEL[period] }
  if (period === 'day') {
    const start = new Date(now)
    start.setHours(0, 0, 0, 0)
    return { from: start.getTime(), to: now, label: PERIOD_LABEL[period] }
  }
  if (period === 'week') {
    const start = new Date(now)
    const day = start.getDay()
    const sinceMonday = day === 0 ? 6 : day - 1
    start.setHours(0, 0, 0, 0)
    start.setDate(start.getDate() - sinceMonday)
    return { from: start.getTime(), to: now, label: PERIOD_LABEL[period] }
  }
  const start = new Date(now)
  start.setDate(1)
  start.setHours(0, 0, 0, 0)
  return { from: start.getTime(), to: now, label: PERIOD_LABEL[period] }
}

/** The list has the plans that finished after this. On the 31st, the month began before those 30 days. */
export function listedFrom(now: number): number {
  return Math.min(now - FINISHED_PLANS_MS, periodRange('month', now).from)
}

/**
 * When a plan was last used: started, published, answered, or held by an agent. An open plan with an
 * agent on it is in use at `now`. A finished run was last used when it ended.
 */
export function lastUsedAt(
  plan: Pick<PlanRecord, 'status' | 'startedAt' | 'endedAt' | 'heartbeatAt' | 'agentSeenAt' | 'lastActiveAt' | 'agentConnected' | 'executionActive'>,
  now: number,
): number {
  if (plan.status !== 'running') return plan.endedAt ?? plan.heartbeatAt
  if (plan.agentConnected || plan.executionActive) return now
  return Math.max(plan.startedAt, plan.heartbeatAt || 0, plan.agentSeenAt ?? 0, plan.lastActiveAt ?? 0)
}

/** True for a plan used at or after `from`. A plan nobody closed stays open for weeks, and is only in the periods it was used in. */
export function usedSince(plan: Parameters<typeof lastUsedAt>[0], from: number, now: number): boolean {
  return lastUsedAt(plan, now) >= from
}

function overlaps(plan: PlanRecord, from: number, to: number): boolean {
  return plan.startedAt <= to && usedSince(plan, from, to)
}

export function buildDashboard(records: PlanRecord[], period: DashboardRange, now = Date.now(), timeZone?: string): DashboardPayload {
  const range = periodRange(period, now, timeZone)
  const newest = [...records].sort((left, right) => right.startedAt - left.startedAt)
  const inRange = newest.filter((plan) => overlaps(plan, range.from, range.to))
  const open = newest.filter((plan) => plan.status === 'running' && plan.startedAt <= range.to)
  const earlier = open.filter((plan) => !overlaps(plan, range.from, range.to)).map((plan) => ({ ...plan, earlier: true }))
  const folders = new Set(inRange.map((plan) => plan.directory).filter((directory) => directory.length > 0))
  return {
    summary: {
      period,
      label: range.label,
      from: range.from,
      to: range.to,
      plans: inRange.length,
      started: inRange.filter((plan) => plan.startedAt >= range.from).length,
      running: open.length,
      active: inRange.filter((plan) => planActivity(plan) === 'active').length,
      idle: inRange.filter((plan) => planActivity(plan) === 'idle').length,
      executed: inRange.filter((plan) => plan.status === 'executed').length,
      interrupted: inRange.filter((plan) => plan.status === 'interrupted').length,
      filesModified: sum(inRange, (plan) => plan.filesModified),
      durationMs: sum(inRange, (plan) => plan.durationMs),
      folders: folders.size,
      questions: sum(open, openQuestions),
      waiting: open.filter((plan) => openQuestions(plan) > 0).length,
      phaseDone: sum(inRange, (plan) => plan.phaseDone),
      phaseTotal: sum(inRange, (plan) => plan.phaseTotal),
      interactionDone: sum(inRange, (plan) => plan.interactionDone),
      interactionTotal: sum(inRange, (plan) => plan.interactionTotal),
    },
    plans: [...inRange, ...earlier],
  }
}
