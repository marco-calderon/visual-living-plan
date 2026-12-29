import { and, desc, eq, gte, isNotNull, lte, sql } from 'drizzle-orm'
import { drizzle, type BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite'
import { STALE_MS } from './registryConstants'
import { isPidAlive } from './pid'
import {
  finishedPlan,
  isPlanMode,
  readProgress,
  type PlanMode,
  type PlanRecord,
  type ProcessPulse,
  type ProcessRecord,
  type ProgressFields,
} from './processRecord'
import { keepProgress, metaFromProcess, metaFromRecord, metaProject, readMeta, type PlanMeta, type SettingsMeta } from './store/meta'
import { migratePlanDatabase } from './store/migrate'
import { readLooks, type ProjectLooks } from './projectLook'
import { createdRecord, readCreatedProjects, readRenames, type ProjectRenames } from './planProject'
import { planEvents, planRuns, planVersions, plans, userSettings } from './store/tables'
import { openSqliteStore } from './store/sqlite'
import type { PlanSubmissionEvent } from './types'

export type StoredPlanSession = {
  id: string
  token: string
  planPath: string
  mode: PlanMode
  iteration: number
  cwd: string
  configPath: string | null
  responsesJson: string
  executionJson: string
  reviewJson: string | null
  commentsJson: string
  startedAt: number
  lastSeenAt: number
  syncRevision?: number
  syncMutationsJson?: string
  themeUpdatedAt?: number
}

/** Inclusive window. A finished run overlaps when it started at or before `to` and ended at or after `from`. */
export type RunWindow = {
  from: number
  to: number
}

/** A live process row with the progress it last reported. */
export type LiveProcess = ProcessRecord & ProgressFields

export type RegistryStore = {
  upsert(record: ProcessRecord & Partial<ProgressFields>): void
  get(id: string): LiveProcess | undefined
  list(): LiveProcess[]
  heartbeat(id: string, pulse: ProcessPulse): LiveProcess | undefined
  remove(id: string): boolean
  prune(options?: { now?: number; staleMs?: number; isAlive?: (pid: number) => boolean }): string[]
  saveSession(session: StoredPlanSession, events?: PlanSubmissionEvent[]): void
  listEvents(planId: string): PlanSubmissionEvent[]
  getSession(id: string): StoredPlanSession | undefined
  getSessionByPath(planPath: string): StoredPlanSession | undefined
  listSessions(): StoredPlanSession[]
  deleteSession(id: string): boolean
  saveRun(record: PlanRecord): void
  /** Finished runs the dashboard shows. Runs deleted from the dashboard are left out. */
  listRuns(window?: RunWindow): PlanRecord[]
  /** Finished runs with the steps saved for each, newest first, for the dashboard. */
  listRunsWithSteps(window: RunWindow): PlanRecord[]
  /** Hide a plan and its finished runs from the dashboard. Nothing is removed. False when no row has that id. */
  softDelete(id: string, at?: number): boolean
  /** Move a plan and its finished runs to a project. Empty is "No project". False when no row has that id. */
  setProject(id: string, choice: string): boolean
  /** The projects the person moved open plans to, by plan id. */
  projectChoices(): Map<string, string>
  /** Give open plans, and every finished run listed under the project `key`, this project as the person's choice. */
  pinProject(key: string, choice: string, openIds: string[], settings: { renames: ProjectRenames; created: string[]; looks: ProjectLooks }): void
  /** Names the person renamed away, and what each one means now. */
  projectRenames(): ProjectRenames
  saveProjectRenames(renames: ProjectRenames): void
  /** Projects the person created. They stay when no plan uses them. */
  createdProjects(): string[]
  saveCreatedProjects(names: string[]): void
  /** The colors and icons the person chose for projects. */
  projectLooks(): ProjectLooks
  saveProjectLooks(looks: ProjectLooks): void
  /** Show the plan row again. Called when the plan is served again. Its earlier runs stay hidden. */
  restore(id: string): void
  /** Ids of plan rows deleted from the dashboard. */
  deletedPlanIds(): Set<string>
  /** Saved documents of each plan, newest first, at most `perPlan` each. The newest is the live file. */
  planDocuments(planIds: string[], perPlan: number): Map<string, Array<{ seq: number; title: string; source: string; createdAt: number }>>
  close(): void
}

type Database = BunSQLiteDatabase<Record<string, unknown>>
type PlanRow = typeof plans.$inferSelect

const notDeleted = (meta: typeof plans.meta | typeof planRuns.meta) => sql`json_extract(${meta}, '$.deletedAt') IS NULL`

const runningProcess = and(eq(plans.status, 'running'), sql`json_extract(${plans.meta}, '$.pid') IS NOT NULL`)

function parsed<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

/** The local service has no accounts, so its settings have one row. */
const LOCAL_SETTINGS = 'local'

/** Saves some of the settings. The others stay. */
function saveSettings(db: Pick<Database, 'insert' | 'select'>, patch: Partial<Pick<SettingsMeta, 'projectRenames' | 'projectsCreated' | 'projectLooks'>>): void {
  const meta = { ...localSettings(db), ...patch }
  db.insert(userSettings).values({ userId: LOCAL_SETTINGS, meta }).onConflictDoUpdate({ target: userSettings.userId, set: { meta } }).run()
}

function localSettings(db: Pick<Database, 'select'>) {
  return db.select().from(userSettings).where(eq(userSettings.userId, LOCAL_SETTINGS)).get()?.meta
}

function toProcess(row: PlanRow, renames: ProjectRenames): LiveProcess | undefined {
  const meta = readMeta(row.meta)
  if (meta.pid == null || row.status !== 'running') return undefined
  return {
    id: row.id,
    pid: meta.pid,
    title: row.title,
    summary: meta.summary,
    agent: meta.agent,
    project: metaProject(meta, renames),
    mode: isPlanMode(row.mode) ? row.mode : 'watch',
    planPath: row.planPath ?? '',
    directory: meta.directory,
    cwd: meta.cwd,
    url: meta.url,
    host: meta.host,
    port: meta.port,
    startedAt: row.startedAt,
    heartbeatAt: row.heartbeatAt,
    pendingCount: meta.pendingCount,
    executionActive: meta.executionActive,
    executionStep: meta.executionStep,
    git: meta.git,
    phaseTotal: meta.phaseTotal,
    phaseDone: meta.phaseDone,
    interactionTotal: meta.interactionTotal,
    interactionDone: meta.interactionDone,
    completionRatio: meta.completionRatio,
    completionState: meta.completionState,
  }
}

function toRecord(row: typeof planRuns.$inferSelect): PlanRecord {
  const meta = readMeta(row.meta)
  const mode = isPlanMode(row.mode) ? row.mode : 'watch'
  const status = row.status === 'executed' || row.status === 'interrupted' ? row.status : 'running'
  return {
    id: row.id,
    pid: meta.pid ?? 0,
    title: row.title,
    summary: meta.summary,
    agent: meta.agent,
    project: metaProject(meta),
    mode,
    planPath: row.planPath ?? '',
    directory: meta.directory,
    cwd: meta.cwd,
    url: meta.url,
    host: meta.host,
    port: meta.port,
    startedAt: row.startedAt,
    heartbeatAt: row.heartbeatAt,
    pendingCount: meta.pendingCount,
    executionActive: meta.executionActive,
    executionStep: meta.executionStep,
    git: meta.git,
    status,
    storedPath: meta.storedPath,
    endedAt: row.endedAt,
    durationMs: meta.durationMs,
    phaseTotal: meta.phaseTotal,
    phaseDone: meta.phaseDone,
    interactionTotal: meta.interactionTotal,
    interactionDone: meta.interactionDone,
    completionRatio: meta.completionRatio,
    completionState: meta.completionState,
    filesModified: meta.filesModified,
    outcome: meta.outcome,
  }
}

function toSession(row: PlanRow): StoredPlanSession | undefined {
  if (!row.token) return undefined
  const meta = readMeta(row.meta)
  return {
    id: row.id,
    token: row.token,
    planPath: row.planPath ?? '',
    mode: isPlanMode(row.mode) ? row.mode : 'watch',
    iteration: meta.iteration,
    cwd: meta.cwd,
    configPath: meta.configPath,
    responsesJson: JSON.stringify(meta.responses ?? {}),
    executionJson: JSON.stringify(meta.execution ?? {}),
    reviewJson: meta.review == null ? null : JSON.stringify(meta.review),
    commentsJson: JSON.stringify(meta.comments ?? []),
    startedAt: row.startedAt,
    lastSeenAt: meta.lastSeenAt ?? row.heartbeatAt,
    syncRevision: meta.syncRevision,
    syncMutationsJson: JSON.stringify(meta.syncMutations ?? []),
    themeUpdatedAt: meta.themeUpdatedAt,
  }
}

function sessionMeta(current: PlanMeta, session: StoredPlanSession): PlanMeta {
  return {
    ...current,
    cwd: session.cwd,
    iteration: session.iteration,
    configPath: session.configPath,
    responses: parsed(session.responsesJson, {}),
    execution: parsed(session.executionJson, {}),
    review: session.reviewJson ? parsed(session.reviewJson, null) : null,
    comments: parsed(session.commentsJson, []),
    lastSeenAt: session.lastSeenAt,
    syncRevision: session.syncRevision ?? current.syncRevision,
    syncMutations: session.syncMutationsJson ? parsed(session.syncMutationsJson, current.syncMutations) : current.syncMutations,
    themeUpdatedAt: session.themeUpdatedAt ?? current.themeUpdatedAt,
  }
}

export async function openRegistryStore(dbPath: string): Promise<RegistryStore> {
  const sqlite = openSqliteStore(dbPath)
  migratePlanDatabase(sqlite)
  const db: Database = drizzle(sqlite.database)
  let closed = false

  /** A plan served again after it closed keeps the project the person moved it to. */
  function earlierChoice(id: string): string | null {
    const run = db.select({ meta: planRuns.meta }).from(planRuns).where(eq(planRuns.id, id)).orderBy(desc(planRuns.startedAt)).limit(1).get()
    return run ? readMeta(run.meta).projectChoice : null
  }

  function runRows(window?: RunWindow) {
    const listed = window
      ? and(
          notDeleted(planRuns.meta),
          lte(planRuns.startedAt, window.to),
          gte(sql`COALESCE(${planRuns.endedAt}, ${planRuns.heartbeatAt}, ${planRuns.startedAt})`, window.from),
        )
      : notDeleted(planRuns.meta)
    return db.select().from(planRuns).where(listed).orderBy(desc(planRuns.startedAt)).all()
  }

  const store: RegistryStore = {
    upsert(record) {
      const incoming = metaFromProcess(record)
      db.transaction((tx) => {
        const existing = tx.select().from(plans).where(eq(plans.id, record.id)).get()
        // Progress the process just reported wins over the stored copy.
        const meta = { ...(existing ? keepProgress(readMeta(existing.meta), incoming) : incoming), ...readProgress(record) }
        if (!existing) meta.projectChoice = earlierChoice(record.id)
        const values = {
          userId: existing?.userId ?? null,
          token: existing?.token ?? null,
          title: record.title,
          mode: record.mode,
          status: existing?.status ?? 'running',
          planPath: record.planPath,
          startedAt: existing?.startedAt ?? record.startedAt,
          endedAt: existing?.endedAt ?? null,
          heartbeatAt: record.heartbeatAt,
          meta,
        }
        if (existing) tx.update(plans).set(values).where(eq(plans.id, record.id)).run()
        else tx.insert(plans).values({ id: record.id, ...values }).run()
      })
    },
    get(id) {
      const row = db.select().from(plans).where(and(eq(plans.id, id), runningProcess)).get()
      return row ? toProcess(row, store.projectRenames()) : undefined
    },
    list() {
      const renames = store.projectRenames()
      return db
        .select()
        .from(plans)
        .where(runningProcess)
        .orderBy(desc(plans.startedAt))
        .all()
        .flatMap((row) => {
          const record = toProcess(row, renames)
          return record ? [record] : []
        })
    },
    heartbeat(id, pulse) {
      const current = store.get(id)
      if (!current) return undefined
      const next: ProcessRecord & Partial<ProgressFields> = {
        ...current,
        ...readProgress(pulse),
        heartbeatAt: pulse.at ?? Date.now(),
        title: pulse.title ?? current.title,
        summary: pulse.summary === undefined ? current.summary : pulse.summary,
        agent: pulse.agent === undefined ? current.agent : pulse.agent,
        project: pulse.project === undefined ? current.project : pulse.project,
        pendingCount: pulse.pendingCount ?? current.pendingCount,
        executionActive: pulse.executionActive ?? current.executionActive,
        executionStep: pulse.executionStep === undefined ? current.executionStep : pulse.executionStep,
        git: pulse.git ?? current.git,
      }
      store.upsert(next)
      return store.get(id)
    },
    remove(id) {
      const removed = db.delete(plans).where(eq(plans.id, id)).returning({ id: plans.id }).all()
      return removed.length > 0
    },
    prune(options) {
      const now = options?.now ?? Date.now()
      const staleMs = options?.staleMs ?? STALE_MS
      const alive = options?.isAlive ?? isPidAlive
      const removed: string[] = []
      for (const record of store.list()) {
        const stale = now - record.heartbeatAt > staleMs
        if (stale || !alive(record.pid)) {
          store.saveRun(finishedPlan(record, 'interrupted', null, now))
          store.remove(record.id)
          removed.push(record.id)
        }
      }
      return removed
    },
    saveSession(session, events) {
      db.transaction((tx) => {
        const existing = tx.select().from(plans).where(eq(plans.id, session.id)).get()
        const meta = sessionMeta(existing ? readMeta(existing.meta) : readMeta(null), session)
        if (!existing) meta.projectChoice = earlierChoice(session.id)
        const values = {
          userId: existing?.userId ?? null,
          token: session.token,
          title: existing?.title ?? '',
          mode: session.mode,
          status: existing?.status ?? 'running',
          planPath: session.planPath,
          startedAt: existing?.startedAt ?? session.startedAt,
          endedAt: existing?.endedAt ?? null,
          heartbeatAt: existing && readMeta(existing.meta).pid != null ? existing.heartbeatAt : session.lastSeenAt,
          meta,
        }
        if (existing) tx.update(plans).set(values).where(eq(plans.id, session.id)).run()
        else tx.insert(plans).values({ id: session.id, ...values }).run()
        if (!events) return
        for (const event of events) {
          const data = JSON.stringify(event.data)
          const eventValues = {
            planId: session.id,
            seq: event.seq,
            event: event.event,
            data,
            createdAt: event.createdAt,
            deliveredAt: event.deliveredAt,
          }
          const found = tx.select({ id: planEvents.id }).from(planEvents).where(eq(planEvents.id, event.id)).get()
          if (found) tx.update(planEvents).set(eventValues).where(eq(planEvents.id, event.id)).run()
          else tx.insert(planEvents).values({ id: event.id, ...eventValues }).run()
        }
      })
    },
    listEvents(planId) {
      return db
        .select()
        .from(planEvents)
        .where(eq(planEvents.planId, planId))
        .orderBy(planEvents.seq)
        .all()
        .flatMap((row) => {
          if (row.event !== 'interaction' && row.event !== 'review' && row.event !== 'comment' && row.event !== 'edit') return []
          const data = parsed(row.data, null)
          if (data == null && row.data !== 'null') return []
          return [{ id: row.id, seq: row.seq, event: row.event, data, createdAt: row.createdAt, deliveredAt: row.deliveredAt }]
        })
    },
    getSession(id) {
      const row = db.select().from(plans).where(and(eq(plans.id, id), isNotNull(plans.token))).get()
      return row ? toSession(row) : undefined
    },
    getSessionByPath(planPath) {
      const row = db.select().from(plans).where(and(eq(plans.planPath, planPath), isNotNull(plans.token))).get()
      return row ? toSession(row) : undefined
    },
    listSessions() {
      return db
        .select()
        .from(plans)
        .where(isNotNull(plans.token))
        .orderBy(desc(plans.startedAt))
        .all()
        .flatMap((row) => {
          const session = toSession(row)
          return session ? [session] : []
        })
    },
    deleteSession(id) {
      return db.transaction((tx) => {
        const existing = tx.select().from(plans).where(eq(plans.id, id)).get()
        if (!existing?.token) return false
        tx.delete(planEvents).where(eq(planEvents.planId, id)).run()
        if (readMeta(existing.meta).pid == null) {
          tx.delete(plans).where(eq(plans.id, id)).run()
          return true
        }
        const meta = readMeta(existing.meta)
        tx.update(plans)
          .set({
            token: null,
            meta: { ...meta, responses: {}, execution: {}, review: null, comments: [], configPath: null },
          })
          .where(eq(plans.id, id))
          .run()
        return true
      })
    },
    saveRun(record) {
      const runId = `${record.id}:${record.startedAt}`
      const values = {
        id: record.id,
        userId: null,
        token: null,
        title: record.title,
        mode: record.mode,
        status: record.status,
        planPath: record.planPath,
        startedAt: record.startedAt,
        endedAt: record.endedAt,
        heartbeatAt: record.heartbeatAt,
        meta: metaFromRecord(record),
      }
      const existing = db.select({ runId: planRuns.runId, meta: planRuns.meta }).from(planRuns).where(eq(planRuns.runId, runId)).get()
      // A run of a plan deleted from the dashboard stays hidden.
      const planRow = db.select({ meta: plans.meta }).from(plans).where(eq(plans.id, record.id)).get()
      const deletedAt = (existing ? readMeta(existing.meta).deletedAt : null) ?? (planRow ? readMeta(planRow.meta).deletedAt : null)
      values.meta.deletedAt = deletedAt
      values.meta.projectChoice = (planRow ? readMeta(planRow.meta).projectChoice : null) ?? (existing ? readMeta(existing.meta).projectChoice : null)
      if (existing) db.update(planRuns).set(values).where(eq(planRuns.runId, runId)).run()
      else db.insert(planRuns).values({ runId, ...values }).run()
    },
    listRuns(window) {
      return runRows(window).map((row) => toRecord(row))
    },
    listRunsWithSteps(window) {
      return runRows(window).map((row) => ({ ...toRecord(row), steps: readMeta(row.meta).steps }))
    },
    softDelete(id, at = Date.now()) {
      return db.transaction((tx) => {
        const mark = sql`json_set(${plans.meta}, '$.deletedAt', ${at})`
        const planRows = tx.update(plans).set({ meta: mark }).where(eq(plans.id, id)).returning({ id: plans.id }).all()
        const runMark = sql`json_set(${planRuns.meta}, '$.deletedAt', ${at})`
        const runRows = tx
          .update(planRuns)
          .set({ meta: runMark })
          .where(and(eq(planRuns.id, id), notDeleted(planRuns.meta)))
          .returning({ runId: planRuns.runId })
          .all()
        if (planRows.length > 0 || runRows.length > 0) return true
        // Already deleted counts as done.
        return Boolean(tx.select({ runId: planRuns.runId }).from(planRuns).where(eq(planRuns.id, id)).get())
      })
    },
    setProject(id, choice) {
      return db.transaction((tx) => {
        const planRows = tx
          .update(plans)
          .set({ meta: sql`json_set(${plans.meta}, '$.projectChoice', ${choice})` })
          .where(eq(plans.id, id))
          .returning({ id: plans.id })
          .all()
        const runRows = tx
          .update(planRuns)
          .set({ meta: sql`json_set(${planRuns.meta}, '$.projectChoice', ${choice})` })
          .where(eq(planRuns.id, id))
          .returning({ runId: planRuns.runId })
          .all()
        return planRows.length > 0 || runRows.length > 0
      })
    },
    pinProject(key, choice, openIds, { renames, created, looks }) {
      db.transaction((tx) => {
        for (const id of openIds) {
          tx.update(plans).set({ meta: sql`json_set(${plans.meta}, '$.projectChoice', ${choice})` }).where(eq(plans.id, id)).run()
        }
        for (const run of tx.select({ runId: planRuns.runId, meta: planRuns.meta }).from(planRuns).all()) {
          if (metaProject(readMeta(run.meta))?.toLowerCase() !== key) continue
          tx.update(planRuns).set({ meta: sql`json_set(${planRuns.meta}, '$.projectChoice', ${choice})` }).where(eq(planRuns.runId, run.runId)).run()
        }
        saveSettings(tx, { projectRenames: Object.fromEntries(renames), projectsCreated: createdRecord(created), projectLooks: looks })
      })
    },
    projectRenames() {
      return readRenames(localSettings(db)?.projectRenames)
    },
    saveProjectRenames(renames) {
      saveSettings(db, { projectRenames: Object.fromEntries(renames) })
    },
    createdProjects() {
      return readCreatedProjects(localSettings(db)?.projectsCreated)
    },
    saveCreatedProjects(names) {
      saveSettings(db, { projectsCreated: createdRecord(names) })
    },
    projectLooks() {
      return readLooks(localSettings(db)?.projectLooks)
    },
    saveProjectLooks(looks) {
      saveSettings(db, { projectLooks: looks })
    },
    projectChoices() {
      const choice = sql<string | null>`json_extract(${plans.meta}, '$.projectChoice')`
      const rows = db.select({ id: plans.id, choice }).from(plans).where(sql`${choice} IS NOT NULL`).all()
      return new Map(rows.map((row) => [row.id, String(row.choice)]))
    },
    restore(id) {
      db.update(plans)
        .set({ meta: sql`json_remove(${plans.meta}, '$.deletedAt')` })
        .where(eq(plans.id, id))
        .run()
    },
    deletedPlanIds() {
      const rows = db
        .select({ id: plans.id })
        .from(plans)
        .where(sql`json_extract(${plans.meta}, '$.deletedAt') IS NOT NULL`)
        .all()
      return new Set(rows.map((row) => row.id))
    },
    planDocuments(planIds, perPlan) {
      const found = new Map<string, Array<{ seq: number; title: string; source: string; createdAt: number }>>()
      for (const id of new Set(planIds)) {
        const rows = db
          .select({ seq: planVersions.seq, title: planVersions.title, body: planVersions.body, createdAt: planVersions.createdAt })
          .from(planVersions)
          .where(eq(planVersions.planId, id))
          .orderBy(desc(planVersions.seq))
          .limit(Math.max(1, perPlan))
          .all()
        if (rows.length > 0) found.set(id, rows.map((row) => ({ seq: row.seq, title: row.title, source: row.body, createdAt: row.createdAt })))
      }
      return found
    },
    close() {
      if (closed) return
      closed = true
      sqlite.close()
    },
  }

  return store
}
