import { buildDashboard, type DashboardPayload, type DashboardPeriod } from '../../src/dashboard'
import { emptyGitSnapshot, isPlanMode, readOutcome, readProgress, type PlanMode, type PlanRecord, type ProgressFields, type ReviewOutcome } from '../../src/processRecord'
import { AGENT_LEASE_MS } from '../../src/agentPresence'
import { planProject } from '../../src/planProject'
import { FINISHED_PLANS_MS, readSteps, type PlanSteps, type ProgressPayload, type ProgressPlan } from '../../src/planSteps'

export type HostedPlanRow = {
  id: string
  title: string | null
  mode: string
  ended_at: number | null
  started_at: number
  /** When the plan was last registered, published, answered, or moved forward by its run. */
  heartbeat_at?: number | null
  version_seq: number | null
  version_title: string | null
  version_at: number | null
  /** `plans.meta` JSON. Progress is saved there after each write to the plan. */
  meta?: string | null
}

const PROGRESS_KEYS = ['phaseTotal', 'phaseDone', 'interactionTotal', 'interactionDone', 'completionRatio', 'completionState'] as const

export const NO_PROGRESS: ProgressFields = {
  phaseTotal: 0,
  phaseDone: 0,
  interactionTotal: 0,
  interactionDone: 0,
  completionRatio: 0,
  completionState: 'idle',
}

/** Progress saved on a plan row, or null when none was saved yet. */
export function hostedProgress(meta: string | null | undefined): ProgressFields | null {
  if (!meta) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(meta)
  } catch {
    return null
  }
  const progress = readProgress(parsed)
  if (!progress.completionState) return null
  return { ...NO_PROGRESS, ...progress }
}

/** What a person's review left on a plan: its mode, and the verdict of the last finished round. */
export type PlanReview = { mode: PlanMode; outcome: ReviewOutcome | null }

/**
 * Save progress into `plans.meta` beside the other keys, the same fields the local store keeps.
 * `usedAt` is set when a write to the plan caused this, so the dashboard counts the plan as used then.
 * `project` is what a newly published version says; undefined leaves the saved one.
 * `steps` are what the Progress page draws; undefined leaves the saved ones.
 * `review` is the plan's mode and its last verdict now; undefined leaves the saved ones.
 */
export async function saveHostedProgress(
  db: D1Database,
  planId: string,
  progress: ProgressFields,
  usedAt?: number,
  project?: string | null,
  steps?: PlanSteps,
  review?: PlanReview,
): Promise<void> {
  const paths = [
    ...[...PROGRESS_KEYS, ...(project === undefined ? [] : ['project'])].map((key) => `'$.${key}', ?`),
    ...(steps === undefined ? [] : [`'$.steps', json(?)`]),
    ...(review === undefined ? [] : [`'$.outcome', ?`]),
  ].join(', ')
  await db
    .prepare(`UPDATE plans SET meta = json_set(COALESCE(meta, '{}'), ${paths})${review === undefined ? '' : ', mode = ?'}${usedAt == null ? '' : ', heartbeat_at = ?'} WHERE id = ?`)
    .bind(
      ...PROGRESS_KEYS.map((key) => progress[key]),
      ...(project === undefined ? [] : [project]),
      ...(steps === undefined ? [] : [JSON.stringify(steps)]),
      ...(review === undefined ? [] : [review.outcome, review.mode]),
      ...(usedAt == null ? [] : [usedAt]),
      planId,
    )
    .run()
}

/**
 * Agent presence saved on a plan row by its plan object. It counts as connected only while the
 * object keeps renewing it, so a lost close cannot leave a plan active.
 */
export function hostedAgentPresence(meta: string | null | undefined, now = Date.now()): { agentConnected: boolean; agentSeenAt: number | null } {
  let parsed: Record<string, unknown> = {}
  try {
    const value = JSON.parse(meta || '{}') as unknown
    if (value && typeof value === 'object' && !Array.isArray(value)) parsed = value as Record<string, unknown>
  } catch {
    // No presence saved.
  }
  const seen = Number(parsed.agentSeenAt)
  const checked = Number(parsed.agentCheckedAt)
  const fresh = Number.isFinite(checked) && now - checked < AGENT_LEASE_MS
  return {
    agentConnected: parsed.agentConnected === true && fresh,
    agentSeenAt: Number.isFinite(seen) && seen > 0 ? seen : null,
  }
}

/** What a plan row knows about its project: the person's choice, and what the newest version says. */
function savedProject(meta: string | null | undefined): { choice?: unknown; source?: unknown } {
  try {
    const value = JSON.parse(meta || '{}') as { projectChoice?: unknown; project?: unknown } | null
    return { choice: value?.projectChoice, source: value?.project }
  } catch {
    return {}
  }
}

/** The project a hosted plan is listed under. */
export function hostedProject(meta: string | null | undefined): string | null {
  return planProject(savedProject(meta))
}

/** True when the person moved the plan to a project, or to "No project". */
export function hostedProjectChosen(meta: string | null | undefined): boolean {
  return typeof savedProject(meta).choice === 'string'
}

/** The last verdict saved on a plan row. Rows saved before 2.56 have none. */
function hostedOutcome(meta: string | null | undefined): ReviewOutcome | null {
  try {
    return readOutcome((JSON.parse(meta || '{}') as { outcome?: unknown } | null)?.outcome)
  } catch {
    return null
  }
}

/** True when the plan was deleted from the dashboard. The row stays stored. */
export function hostedDeleted(meta: string | null | undefined): boolean {
  if (!meta) return false
  try {
    const value = JSON.parse(meta) as { deletedAt?: unknown } | null
    return typeof value?.deletedAt === 'number'
  } catch {
    return false
  }
}

export type HostedDashboardPlan = PlanRecord & {
  fileUrl?: string
  historyUrl?: string
}

/** Map hosted plan rows onto the same dashboard payload the local control page reads. */
export function hostedDashboard(
  rows: HostedPlanRow[],
  period: DashboardPeriod,
  origin: string,
  now = Date.now(),
  timeZone?: string,
): DashboardPayload {
  return buildDashboard(hostedPlans(rows, origin, now), period, now, timeZone)
}

function hostedPlans(rows: HostedPlanRow[], origin: string, now: number): HostedDashboardPlan[] {
  return rows.filter((row) => !hostedDeleted(row.meta)).map((row) => {
    const running = row.ended_at == null
    const startedAt = row.started_at
    const endedAt = row.ended_at
    const version = row.version_seq == null ? null : row.version_seq
    const record: HostedDashboardPlan = {
      id: row.id,
      pid: 0,
      title: row.version_title || row.title || 'Living plan',
      summary: null,
      agent: null,
      project: hostedProject(row.meta),
      mode: isPlanMode(row.mode) ? row.mode : 'watch',
      planPath: '',
      directory: `/plans/${row.id}/`,
      cwd: '',
      url: `${origin}/plans/${row.id}/`,
      host: originHost(origin),
      port: 0,
      startedAt,
      heartbeatAt: row.version_at ?? startedAt,
      lastActiveAt: row.heartbeat_at ?? null,
      pendingCount: 0,
      executionActive: false,
      executionStep: version == null ? null : `version ${version}`,
      git: emptyGitSnapshot('stored on this host'),
      status: running ? 'running' : 'executed',
      storedPath: version == null ? null : `version ${version}`,
      endedAt,
      durationMs: Math.max(0, (endedAt ?? now) - startedAt),
      ...(hostedProgress(row.meta) ?? NO_PROGRESS),
      ...(running ? hostedAgentPresence(row.meta, now) : { agentConnected: false, agentSeenAt: null }),
      filesModified: 0,
      outcome: hostedOutcome(row.meta),
    }
    if (version != null) {
      record.fileUrl = `/plans/${row.id}/document`
      record.historyUrl = `/plans/${row.id}/history`
    }
    return record
  })
}

/** The steps saved on a plan row, or null when none were saved yet. */
export function hostedSteps(meta: string | null | undefined): PlanSteps | null {
  try {
    return readSteps((JSON.parse(meta || '{}') as { steps?: unknown } | null)?.steps)
  } catch {
    return null
  }
}

/** The rows the Progress page shows: open plans, and plans that finished lately. */
export function progressRows(rows: HostedPlanRow[], now = Date.now()): HostedPlanRow[] {
  return rows.filter((row) => !hostedDeleted(row.meta) && (row.ended_at == null || row.ended_at >= now - FINISHED_PLANS_MS))
}

/** The Progress page's payload: the dashboard's rows, each with its steps. */
export function hostedProgressPage(rows: HostedPlanRow[], origin: string, now = Date.now()): ProgressPayload {
  return { plans: plansWithSteps(rows, origin, now), measuring: stepsDue(rows, now).length }
}

/** The dashboard's records, each with its steps: what a device keeps of the account's plans. */
export function plansWithSteps(rows: HostedPlanRow[], origin: string, now = Date.now()): ProgressPlan[] {
  const steps = new Map(rows.map((row) => [row.id, hostedSteps(row.meta)]))
  return hostedPlans(rows, origin, now).map((plan) => ({ ...plan, steps: steps.get(plan.id) ?? null }))
}

/** The Progress page's plans whose steps were never saved, and may be measured now. */
export function stepsDue(rows: HostedPlanRow[], now = Date.now()): HostedPlanRow[] {
  return progressRows(rows, now).filter((row) => !hostedSteps(row.meta) && backfillDue(row.meta, 'stepsBackfillFailedAt', now))
}

function originHost(origin: string): string {
  try {
    return new URL(origin).host
  } catch {
    return ''
  }
}

/** A dashboard backfill that failed is tried again after this long, not on every refresh. */
export const BACKFILL_RETRY_MS = 60 * 60_000

export type BackfillKey = 'versionBackfillFailedAt' | 'progressBackfillFailedAt' | 'stepsBackfillFailedAt'

/** False while a failed backfill of this kind is newer than `BACKFILL_RETRY_MS`. */
export function backfillDue(meta: string | null | undefined, key: BackfillKey, now = Date.now()): boolean {
  let failedAt = Number.NaN
  try {
    const value = JSON.parse(meta || '{}') as Record<string, unknown> | null
    failedAt = Number(value?.[key])
  } catch {
    // No failure saved.
  }
  return !Number.isFinite(failedAt) || now - failedAt >= BACKFILL_RETRY_MS
}

/** Save a failed backfill on the plan row, so the next refreshes skip it. Best effort. */
export async function saveBackfillFailure(db: D1Database, planId: string, key: BackfillKey, now = Date.now()): Promise<string | null> {
  try {
    const row = await db
      .prepare(`UPDATE plans SET meta = json_set(COALESCE(meta, '{}'), '$.${key}', ?) WHERE id = ? RETURNING meta`)
      .bind(now, planId)
      .first<{ meta: string }>()
    return row?.meta ?? null
  } catch {
    return null
  }
}
