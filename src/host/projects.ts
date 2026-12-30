import {
  createdRecord,
  findProject,
  joinsProject,
  listProjects,
  newProject,
  planProjectChange,
  plansMove,
  projectChange,
  readCreatedProjects,
  readRenames,
  reclaimProject,
  type PlansMove,
  type ProjectList,
  type ProjectRenames,
} from '../planProject'
import { LOOK_ERROR, lookBeside, lookChange, looksRenamed, readLooks, withLook, type ProjectLook, type ProjectLooks } from '../projectLook'
import { ensureUserSettings } from './accountSettings'
import { hostedDeleted, hostedProject, hostedProjectChosen } from './hostedDashboard'

/** The account's projects as its plan rows give them, with the renames that apply to names agents write. */
export type AccountProjects = ProjectList & {
  renames: ProjectRenames
  /** True when the person chose the plan's project. */
  chosen: (planId: string) => boolean
}

type PlanRow = { id: string; meta: string | null; started_at: number; heartbeat_at: number | null }

/** What the settings row keeps about projects. */
type ProjectSettings = { renames: ProjectRenames; created: string[]; looks: ProjectLooks }

function settingsIn(meta: string | null | undefined): ProjectSettings {
  let saved: { projectRenames?: unknown; projectsCreated?: unknown; projectLooks?: unknown } | null = null
  try {
    saved = JSON.parse(meta || '{}')
  } catch {
    // Nothing saved.
  }
  return { renames: readRenames(saved?.projectRenames), created: readCreatedProjects(saved?.projectsCreated), looks: readLooks(saved?.projectLooks) }
}

/** The account's renames, created projects, and their looks. They are kept in its settings row. */
export async function readProjectSettings(db: D1Database, userId: string): Promise<ProjectSettings> {
  await ensureUserSettings(db)
  const row = await db.prepare('SELECT meta FROM user_settings WHERE user_id = ?').bind(userId).first<{ meta: string }>()
  return settingsIn(row?.meta)
}

/** The renames of the account a plan belongs to. */
export async function planOwnerRenames(db: D1Database, planId: string): Promise<ProjectRenames> {
  await ensureUserSettings(db)
  const row = await db
    .prepare('SELECT s.meta FROM plans p JOIN user_settings s ON s.user_id = p.user_id WHERE p.id = ?')
    .bind(planId)
    .first<{ meta: string }>()
  return settingsIn(row?.meta).renames
}

function changedKeys<T>(before: Record<string, T>, after: Record<string, T>): Record<string, T | null> {
  const changed = Object.entries(after).filter(([key, value]) => !Object.hasOwn(before, key) || JSON.stringify(before[key]) !== JSON.stringify(value))
  const gone = Object.keys(before).filter((key) => !Object.hasOwn(after, key))
  return Object.fromEntries([...changed, ...gone.map((key) => [key, null] as const)])
}

/** Writes only the renames, created projects, and looks that changed, so a change from another tab at the same moment stays. A null removes a name. */
function saveProjectSettings(db: D1Database, userId: string, before: ProjectSettings, after: ProjectSettings): D1PreparedStatement {
  const saved = JSON.stringify({
    projectRenames: changedKeys(Object.fromEntries(before.renames), Object.fromEntries(after.renames)),
    projectsCreated: changedKeys(createdRecord(before.created), createdRecord(after.created)),
    projectLooks: changedKeys(before.looks, after.looks),
  })
  return db
    .prepare(
      `INSERT INTO user_settings (user_id, meta) VALUES (?, json_patch('{}', ?))
       ON CONFLICT(user_id) DO UPDATE SET meta = json_patch(user_settings.meta, ?)`,
    )
    .bind(userId, saved, saved)
}

async function planRows(db: D1Database, userId: string): Promise<PlanRow[]> {
  const listed = await db.prepare('SELECT id, meta, started_at, heartbeat_at FROM plans WHERE user_id = ?').bind(userId).all<PlanRow>()
  return (listed.results ?? []).filter((row) => !hostedDeleted(row.meta))
}

type ProjectRow = { id: string; meta?: string | null; started_at: number; heartbeat_at?: number | null }

const listRows = (rows: ProjectRow[], created: string[]) =>
  listProjects(
    rows.map((row) => ({ id: row.id, project: hostedProject(row.meta), usedAt: Math.max(row.started_at, row.heartbeat_at ?? 0) })),
    created,
  )

export async function accountProjects(db: D1Database, userId: string): Promise<AccountProjects> {
  const rows = await planRows(db, userId)
  const { renames, created } = await readProjectSettings(db, userId)
  return {
    ...listRows(rows, created),
    renames,
    chosen: (planId) => hostedProjectChosen(rows.find((row) => row.id === planId)?.meta),
  }
}

/** The projects a dashboard answer lists, from the plan rows it has read already. It reads one more row. */
export async function dashboardProjects(db: D1Database, userId: string, rows: ProjectRow[]): Promise<ProjectList['projects']> {
  const { created } = await readProjectSettings(db, userId)
  return listRows(rows.filter((row) => !hostedDeleted(row.meta)), created).projects
}

/** GET /api/account/projects: every project, whatever period the dashboard shows. */
export async function accountProjectsRead(db: D1Database, userId: string): Promise<Response> {
  const { created } = await readProjectSettings(db, userId)
  return Response.json(listRows(await planRows(db, userId), created), { headers: { 'cache-control': 'no-store' } })
}

/** POST /api/account/projects: create a project before a plan uses it. */
export async function accountProjectsCreate(db: D1Database, userId: string, body: unknown): Promise<Response> {
  const asked = newProject(body)
  if ('error' in asked) return Response.json(asked, { status: 400 })
  const look = lookBeside(body)
  if (look === null) return Response.json({ error: LOOK_ERROR }, { status: 400 })
  const saved = await readProjectSettings(db, userId)
  const taken = findProject(asked.name, listRows(await planRows(db, userId), saved.created).projects)
  if (taken) return Response.json({ error: 'This project already exists', name: taken.name }, { status: 409 })
  // An old name used again is a project of its own from now on.
  await saveProjectSettings(db, userId, saved, {
    renames: reclaimProject(asked.name, saved.renames) ?? saved.renames,
    created: [...saved.created, asked.name],
    looks: look ? withLook(saved.looks, asked.name, look) : saved.looks,
  }).run()
  return Response.json({ ok: true, name: asked.name }, { status: 201 })
}

/** PUT /api/account/projects/plans: move several plans to one project, or to none. */
export async function accountPlansMove(db: D1Database, userId: string, body: unknown): Promise<Response> {
  const move = plansMove(body)
  if ('error' in move) return Response.json(move, { status: 400 })
  const plans = await movePlans(db, userId, move)
  if (plans.length === 0) return Response.json({ error: 'Plan not found' }, { status: 404 })
  return Response.json({ ok: true, project: move.choice || null, plans })
}

/**
 * Save the project the person chose for these plans, beside the project their versions name, so
 * publishing again does not undo it. Returns the ids of the plans that moved.
 */
export async function movePlans(db: D1Database, userId: string, { ids, choice }: PlansMove): Promise<string[]> {
  const moved = await db
    .prepare(
      `UPDATE plans SET meta = json_set(COALESCE(meta, '{}'), '$.projectChoice', ?)
       WHERE user_id = ? AND id IN (SELECT value FROM json_each(?)) AND json_extract(COALESCE(meta, '{}'), '$.deletedAt') IS NULL
       RETURNING id`,
    )
    .bind(choice, userId, JSON.stringify(ids))
    .all<{ id: string }>()
  const plans = (moved.results ?? []).map((row) => row.id)
  if (choice && plans.length > 0) {
    // The person uses this name again, so a rename away from it ends.
    const settings = await readProjectSettings(db, userId)
    const renames = reclaimProject(choice, settings.renames)
    if (renames) await saveProjectSettings(db, userId, settings, { ...settings, renames }).run()
  }
  return plans
}

async function accountProjectLook(db: D1Database, userId: string, { project, look }: { project: string; look: ProjectLook }): Promise<Response> {
  const saved = await readProjectSettings(db, userId)
  const found = findProject(project, listRows(await planRows(db, userId), saved.created).projects)
  if (!found) return Response.json({ error: 'Project not found' }, { status: 404 })
  await saveProjectSettings(db, userId, saved, { ...saved, looks: withLook(saved.looks, project, look) }).run()
  return Response.json({ ok: true, name: found.name })
}

/** PUT /api/account/projects: change a project's look, rename it, merge it into another, or remove it. No plan is deleted. */
export async function accountProjectsChange(db: D1Database, userId: string, body: unknown): Promise<Response> {
  const looking = lookChange(body)
  if (looking) return 'error' in looking ? Response.json(looking, { status: 400 }) : accountProjectLook(db, userId, looking)
  const change = projectChange(body)
  if ('error' in change) return Response.json(change, { status: 400 })
  const look = lookBeside(body)
  if (look === null) return Response.json({ error: LOOK_ERROR }, { status: 400 })
  const rows = await planRows(db, userId)
  const before = await readProjectSettings(db, userId)
  const projects = listRows(rows, before.created).projects
  const planned = planProjectChange(change, projects, before.renames, before.created)
  if (planned.status === 'missing') return Response.json({ error: 'Project not found' }, { status: 404 })
  if (planned.status === 'taken') return Response.json({ error: 'Another project has this name', name: planned.name }, { status: 409 })
  const ids = rows.filter((row) => hostedProject(row.meta)?.toLowerCase() === planned.key).map((row) => row.id)
  const looks = looksRenamed(before.looks, change.project, planned.choice || null, joinsProject(change, projects), look)
  await db.batch([
    saveProjectSettings(db, userId, before, { ...planned, looks }),
    db
      .prepare(
        `UPDATE plans SET meta = json_set(COALESCE(meta, '{}'), '$.projectChoice', ?) WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))`,
      )
      .bind(planned.choice, userId, JSON.stringify(ids)),
  ])
  return Response.json({ ok: true, name: planned.choice || null, plans: ids.length })
}
