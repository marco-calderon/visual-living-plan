import {
  listProjects,
  planProjectChange,
  projectChange,
  readRenames,
  reclaimProject,
  type ProjectList,
  type ProjectRenames,
} from '../planProject'
import { ensureUserSettings } from './accountSettings'
import { hostedDeleted, hostedProject, hostedProjectChosen } from './hostedDashboard'

/** The account's projects as its plan rows give them, with the renames that apply to names agents write. */
export type AccountProjects = ProjectList & {
  renames: ProjectRenames
  /** True when the person chose the plan's project. */
  chosen: (planId: string) => boolean
}

type PlanRow = { id: string; meta: string | null; started_at: number; heartbeat_at: number | null }

function renamesIn(meta: string | null | undefined): ProjectRenames {
  try {
    return readRenames((JSON.parse(meta || '{}') as { projectRenames?: unknown } | null)?.projectRenames)
  } catch {
    return new Map()
  }
}

/** The account's renames. They are kept in its settings row, under `projectRenames`. */
export async function readProjectRenames(db: D1Database, userId: string): Promise<ProjectRenames> {
  await ensureUserSettings(db)
  const row = await db.prepare('SELECT meta FROM user_settings WHERE user_id = ?').bind(userId).first<{ meta: string }>()
  return renamesIn(row?.meta)
}

/** The renames of the account a plan belongs to. */
export async function planOwnerRenames(db: D1Database, planId: string): Promise<ProjectRenames> {
  await ensureUserSettings(db)
  const row = await db
    .prepare('SELECT s.meta FROM plans p JOIN user_settings s ON s.user_id = p.user_id WHERE p.id = ?')
    .bind(planId)
    .first<{ meta: string }>()
  return renamesIn(row?.meta)
}

/** Writes only the renames that changed, so a change from another tab at the same moment stays. A null removes a name. */
function saveRenames(db: D1Database, userId: string, before: ProjectRenames, after: ProjectRenames): D1PreparedStatement {
  const changed = new Map<string, string | null>([...after].filter(([key, name]) => before.get(key) !== name))
  for (const key of before.keys()) if (!after.has(key)) changed.set(key, null)
  const saved = JSON.stringify({ projectRenames: Object.fromEntries(changed) })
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

const listRows = (rows: PlanRow[]) =>
  listProjects(rows.map((row) => ({ id: row.id, project: hostedProject(row.meta), usedAt: Math.max(row.started_at, row.heartbeat_at ?? 0) })))

export async function accountProjects(db: D1Database, userId: string): Promise<AccountProjects> {
  const rows = await planRows(db, userId)
  return {
    ...listRows(rows),
    renames: await readProjectRenames(db, userId),
    chosen: (planId) => hostedProjectChosen(rows.find((row) => row.id === planId)?.meta),
  }
}

/** GET /api/account/projects: every project in use, whatever period the dashboard shows. */
export async function accountProjectsRead(db: D1Database, userId: string): Promise<Response> {
  return Response.json(listRows(await planRows(db, userId)), { headers: { 'cache-control': 'no-store' } })
}

/** PUT /api/account/projects: rename a project, merge it into another, or remove it. No plan is deleted. */
export async function accountProjectsChange(db: D1Database, userId: string, body: unknown): Promise<Response> {
  const change = projectChange(body)
  if ('error' in change) return Response.json(change, { status: 400 })
  const rows = await planRows(db, userId)
  const before = await readProjectRenames(db, userId)
  const planned = planProjectChange(change, listRows(rows).projects, before)
  if (planned.status === 'missing') return Response.json({ error: 'Project not found' }, { status: 404 })
  if (planned.status === 'taken') return Response.json({ error: 'Another project has this name', name: planned.name }, { status: 409 })
  const ids = rows.filter((row) => hostedProject(row.meta)?.toLowerCase() === planned.key).map((row) => row.id)
  await db.batch([
    saveRenames(db, userId, before, planned.renames),
    db
      .prepare(
        `UPDATE plans SET meta = json_set(COALESCE(meta, '{}'), '$.projectChoice', ?) WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))`,
      )
      .bind(planned.choice, userId, JSON.stringify(ids)),
  ])
  return Response.json({ ok: true, name: planned.choice || null, plans: ids.length })
}

/** The person moved a plan to this project, so a rename away from its name ends. */
export async function reclaimAccountProject(db: D1Database, userId: string, choice: string): Promise<void> {
  const before = await readProjectRenames(db, userId)
  const renames = reclaimProject(choice, before)
  if (renames) await saveRenames(db, userId, before, renames).run()
}
