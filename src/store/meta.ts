import type { IdempotencyRecord } from '../offlineSync'
import { planProject, type ProjectRenames } from '../planProject'
import {
  emptyGitSnapshot,
  type CompletionState,
  type GitSnapshot,
  type PlanRecord,
  type ProcessRecord,
  type ReviewOutcome,
} from '../processRecord'
import { readSteps, type PlanSteps } from '../planSteps'

/** Configuration stored in `plans.meta` and `plan_runs.meta`. Both hosts read the same object. */
export type PlanMeta = {
  pid: number | null
  summary: string | null
  agent: string | null
  /** The project the plan had when it was last saved. */
  project: string | null
  /** The project the person moved the plan to. Empty is "No project"; null is no choice. */
  projectChoice: string | null
  storedPath: string | null
  directory: string
  cwd: string
  url: string
  host: string
  port: number
  durationMs: number
  pendingCount: number
  phaseTotal: number
  phaseDone: number
  interactionTotal: number
  interactionDone: number
  completionRatio: number
  completionState: CompletionState
  /** What the dashboard draws. Null when they were never saved. */
  steps: PlanSteps | null
  executionActive: boolean
  executionStep: string | null
  filesModified: number
  outcome: ReviewOutcome | null
  git: GitSnapshot
  iteration: number
  configPath: string | null
  responses: unknown
  execution: unknown
  review: unknown
  comments: unknown
  tier: string | null
  lastSeenAt: number | null
  syncRevision: number
  syncMutations: IdempotencyRecord[]
  themeUpdatedAt: number
  /** Set when the plan was deleted from the dashboard. The row and its data stay. */
  deletedAt: number | null
}

/** Account settings. The local service has one row, `local`, with only what it keeps about projects. */
export type SettingsMeta = {
  accent?: string
  pageWidth?: string
  diffsTheme?: string
  wrapCode?: boolean
  projectRenames?: Record<string, string>
  projectsCreated?: Record<string, string>
  projectLooks?: Record<string, { color: string; icon: string }>
}

export function emptyMeta(patch: Partial<PlanMeta> = {}): PlanMeta {
  const { git, ...rest } = patch
  return {
    pid: null,
    summary: null,
    agent: null,
    project: null,
    projectChoice: null,
    storedPath: null,
    directory: '',
    cwd: '',
    url: '',
    host: '',
    port: 0,
    durationMs: 0,
    pendingCount: 0,
    phaseTotal: 0,
    phaseDone: 0,
    interactionTotal: 0,
    interactionDone: 0,
    completionRatio: 0,
    completionState: 'idle',
    steps: null,
    executionActive: false,
    executionStep: null,
    filesModified: 0,
    outcome: null,
    iteration: 1,
    configPath: null,
    responses: {},
    execution: {},
    review: null,
    comments: [],
    tier: null,
    lastSeenAt: null,
    syncRevision: 0,
    syncMutations: [],
    themeUpdatedAt: 0,
    deletedAt: null,
    ...rest,
    git: { ...emptyGitSnapshot(), ...(git ?? {}) },
  }
}

export function metaFromProcess(record: ProcessRecord): PlanMeta {
  const git = record.git ?? emptyGitSnapshot()
  return emptyMeta({
    pid: record.pid,
    summary: record.summary,
    agent: record.agent,
    project: record.project ?? null,
    directory: record.directory,
    cwd: record.cwd,
    url: record.url,
    host: record.host,
    port: record.port,
    pendingCount: record.pendingCount,
    executionActive: record.executionActive,
    executionStep: record.executionStep,
    filesModified: git.changedFiles,
    git,
  })
}

export function metaFromRecord(record: PlanRecord): PlanMeta {
  const git = record.git ?? emptyGitSnapshot()
  return emptyMeta({
    pid: record.pid,
    summary: record.summary,
    agent: record.agent,
    project: record.project ?? null,
    storedPath: record.storedPath,
    directory: record.directory,
    cwd: record.cwd,
    url: record.url,
    host: record.host,
    port: record.port,
    durationMs: record.durationMs,
    pendingCount: record.pendingCount,
    phaseTotal: record.phaseTotal,
    phaseDone: record.phaseDone,
    interactionTotal: record.interactionTotal,
    interactionDone: record.interactionDone,
    completionRatio: record.completionRatio,
    completionState: record.completionState,
    steps: record.steps ?? null,
    executionActive: record.executionActive,
    executionStep: record.executionStep,
    filesModified: record.filesModified,
    outcome: record.outcome,
    git,
  })
}

/** Progress fields stay when a live process row is written again. */
export function keepProgress(current: PlanMeta, incoming: PlanMeta): PlanMeta {
  return {
    ...incoming,
    projectChoice: current.projectChoice,
    storedPath: current.storedPath,
    durationMs: current.durationMs,
    phaseTotal: current.phaseTotal,
    phaseDone: current.phaseDone,
    interactionTotal: current.interactionTotal,
    interactionDone: current.interactionDone,
    completionRatio: current.completionRatio,
    completionState: current.completionState,
    steps: current.steps,
    outcome: current.outcome,
    iteration: current.iteration,
    configPath: current.configPath,
    responses: current.responses,
    execution: current.execution,
    review: current.review,
    comments: current.comments,
    tier: current.tier,
    lastSeenAt: current.lastSeenAt,
    syncRevision: current.syncRevision,
    syncMutations: current.syncMutations,
    themeUpdatedAt: current.themeUpdatedAt,
    deletedAt: current.deletedAt,
  }
}

export function readMeta(value: unknown): PlanMeta {
  let parsed = value
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value) as unknown
    } catch {
      parsed = null
    }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyMeta()
  const record = parsed as Partial<PlanMeta>
  const meta = emptyMeta({
    ...record,
    git: record.git ? { ...emptyGitSnapshot(), ...record.git } : emptyGitSnapshot(),
  })
  if (typeof meta.syncRevision !== 'number' || !Number.isFinite(meta.syncRevision)) meta.syncRevision = 0
  if (!Array.isArray(meta.syncMutations)) meta.syncMutations = []
  if (typeof meta.themeUpdatedAt !== 'number' || !Number.isFinite(meta.themeUpdatedAt)) meta.themeUpdatedAt = 0
  if (typeof meta.deletedAt !== 'number' || !Number.isFinite(meta.deletedAt)) meta.deletedAt = null
  if (typeof meta.projectChoice !== 'string') meta.projectChoice = null
  meta.steps = readSteps(meta.steps)
  return meta
}

/** The project a stored plan or run is listed under. Rows saved before 2.51 only know their Git folder. */
export function metaProject(meta: PlanMeta, renames?: ProjectRenames): string | null {
  const folder = meta.git.isRepo ? (meta.git.root ?? '').replace(/[\\/]+$/, '').split(/[\\/]/).pop() : null
  return planProject({ choice: meta.projectChoice, source: meta.project, repo: meta.git.repo ?? folder }, renames)
}
