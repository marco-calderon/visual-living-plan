/** Longest project name kept. */
export const PROJECT_NAME_LIMIT = 60

/** Characters that take no space or turn the text around. The joiners stay: emoji and Persian words need them. */
const HIDDEN = /[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g

/**
 * A project name as a dashboard shows it: one line, trimmed, at most 60 characters. Null when there
 * is none, nothing in it can be seen, or it is "No project", the name of the section for the rest.
 */
export function projectName(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const name = Array.from(String(value).replace(HIDDEN, '').replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim())
    .slice(0, PROJECT_NAME_LIMIT)
    .join('')
    .trim()
  return /[^\s\u200c\u200d\u3164]/.test(name) && name.toLowerCase() !== 'no project' ? name : null
}

/** Two names that differ only in capitals are one project. */
const keyOf = (name: string) => name.toLowerCase()

/**
 * Names the person renamed or merged away, in small letters, and the project each one now means.
 * They apply to the names agents write. A project the person picks for a plan is taken as it is.
 */
export type ProjectRenames = Map<string, string>

/** Saved renames, without anything that is not one. */
export function readRenames(value: unknown): ProjectRenames {
  const renames: ProjectRenames = new Map()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return renames
  for (const [key, saved] of Object.entries(value)) {
    const name = projectName(saved)
    if (name) renames.set(key, name)
  }
  return renames
}

/** The project a name from an agent means now. */
export function renamedProject(name: string | null, renames: ProjectRenames): string | null {
  return name === null ? null : (renames.get(keyOf(name)) ?? name)
}

/**
 * The project a plan belongs to. The person's choice on the dashboard wins, where an empty choice
 * means "No project". Then the plan's own `project`, then the Git repository it is in, each under
 * the name it was renamed to.
 */
export function planProject(plan: { choice?: unknown; source?: unknown; repo?: string | null }, renames: ProjectRenames = new Map()): string | null {
  if (typeof plan.choice === 'string') return projectName(plan.choice)
  return renamedProject(projectName(plan.source) ?? projectName(plan.repo), renames)
}

/** One plan as the list of projects counts it. */
export type ProjectPlan = { id: string; project: string | null; usedAt: number }

/**
 * A project on the dashboard. One that the person created stays when no plan uses it, and has no
 * last use then. Any other project exists only while a plan names it.
 */
export type ProjectSummary = { name: string; plans: number; lastUsedAt: number | null; created: boolean }

/** Every project, in alphabetical order, and how many plans have none. */
export type ProjectList = { projects: ProjectSummary[]; loose: number }

/** Saved names of the projects the person created, each once, without anything that is not a name. */
export function readCreatedProjects(value: unknown): string[] {
  const names = new Map<string, string>()
  for (const saved of value && typeof value === 'object' && !Array.isArray(value) ? Object.values(value) : []) {
    const name = projectName(saved)
    if (name && !names.has(keyOf(name))) names.set(keyOf(name), name)
  }
  return [...names.values()]
}

/** How the created projects are saved: each name under itself in small letters, so one can be added or removed without the others. */
export const createdRecord = (names: string[]): Record<string, string> => Object.fromEntries(names.map((name) => [keyOf(name), name]))

/**
 * Counts each plan once in a project, also when it has several runs there. A project reads as its
 * last used plan spells it. `created` are the projects that stay without a plan.
 */
export function listProjects(plans: ProjectPlan[], created: string[] = []): ProjectList {
  const found = new Map<string, { name: string; ids: Set<string>; lastUsedAt: number }>()
  const kept = new Set(created.map(keyOf))
  for (const name of created) found.set(keyOf(name), { name, ids: new Set(), lastUsedAt: -1 })
  const loose = new Set<string>()
  for (const plan of plans) {
    if (plan.project === null) {
      loose.add(plan.id)
      continue
    }
    const entry = found.get(keyOf(plan.project)) ?? { name: plan.project, ids: new Set<string>(), lastUsedAt: -1 }
    entry.ids.add(plan.id)
    if (plan.usedAt > entry.lastUsedAt) {
      entry.lastUsedAt = plan.usedAt
      entry.name = plan.project
    }
    found.set(keyOf(plan.project), entry)
  }
  const projects = [...found].map(([key, { name, ids, lastUsedAt }]) => ({
    name,
    plans: ids.size,
    lastUsedAt: ids.size > 0 ? lastUsedAt : null,
    created: kept.has(key),
  }))
  return { projects: projects.sort((left, right) => left.name.localeCompare(right.name)), loose: loose.size }
}

/** A request to rename a project, or to remove it when `name` is null. */
export type ProjectChange = { project: string; name: string | null; merge: boolean }

/** The change in a request body, or what is wrong with it. */
export function projectChange(body: unknown): ProjectChange | { error: string } {
  const raw = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const project = typeof raw.project === 'string' ? projectName(raw.project) : null
  if (!project) return { error: 'project must be the name of a project' }
  if (raw.name === null) return { project, name: null, merge: false }
  const name = typeof raw.name === 'string' ? projectName(raw.name) : null
  return name ? { project, name, merge: raw.merge === true } : { error: 'name must be a project name, or null to remove the project' }
}

export type PlannedChange =
  | { status: 'missing' }
  /** Another project has the name, and the request did not ask for a merge. */
  | { status: 'taken'; name: string }
  /** `choice` is saved as the person's choice on every plan of the project `key`. Empty is "No project". */
  | { status: 'ok'; key: string; choice: string; renames: ProjectRenames; created: string[] }

/**
 * What a rename, a merge, or a removal saves. The plans the project has now get the new name as the
 * person's choice, so no later version moves them back. The rename covers plans that come later.
 */
export function planProjectChange(change: ProjectChange, projects: ProjectSummary[], saved: ProjectRenames, created: string[] = []): PlannedChange {
  const key = keyOf(change.project)
  if (!projects.some((project) => keyOf(project.name) === key)) return { status: 'missing' }
  const renames = new Map(saved)
  const others = created.filter((name) => keyOf(name) !== key)
  if (change.name === null) {
    // A later plan with this name makes the project again, so nothing may still point to it.
    for (const [from, to] of saved) if (keyOf(to) === key) renames.delete(from)
    return { status: 'ok', key, choice: '', renames, created: others }
  }
  const target = keyOf(change.name)
  const other = target === key ? undefined : projects.find((project) => keyOf(project.name) === target)
  if (other && !change.merge) return { status: 'taken', name: other.name }
  const name = other?.name ?? change.name
  for (const [from, to] of saved) if (keyOf(to) === key) renames.set(from, name)
  renames.delete(target)
  renames.set(key, name)
  const wasCreated = others.length < created.length
  return { status: 'ok', key, choice: name, renames, created: wasCreated && !others.some((kept) => keyOf(kept) === target) ? [...others, name] : others }
}

/** True when a rename makes the project part of another one that exists. */
export function joinsProject(change: ProjectChange, projects: ProjectSummary[]): boolean {
  return change.name !== null && keyOf(change.name) !== keyOf(change.project) && findProject(change.name, projects) !== undefined
}

/** The name in a request to create a project, or what is wrong with it. */
export function newProject(body: unknown): { name: string } | { error: string } {
  const raw = body && typeof body === 'object' && 'name' in body ? body.name : null
  const name = typeof raw === 'string' ? projectName(raw) : null
  return name ? { name } : { error: 'name must be a project name' }
}

/** The project that has this name now, in any capitals. */
export function findProject(name: string, projects: ProjectSummary[]): ProjectSummary | undefined {
  return projects.find((project) => keyOf(project.name) === keyOf(name))
}

/**
 * The renames after the person puts a plan in the project `choice`. A name they use again means
 * that project from now on, not the one it was renamed to. Null when nothing changes.
 */
export function reclaimProject(choice: string, saved: ProjectRenames): ProjectRenames | null {
  const to = saved.get(keyOf(choice))
  if (to === undefined || keyOf(to) === keyOf(choice)) return null
  const renames = new Map(saved)
  renames.delete(keyOf(choice))
  return renames
}

/** The choice in a "Move to project" request: a name, or an empty one for "No project". Undefined when the body is not one. */
export function projectChoice(body: unknown): string | undefined {
  if (!body || typeof body !== 'object' || !('project' in body)) return undefined
  if (body.project === null) return ''
  return typeof body.project === 'string' ? (projectName(body.project) ?? '') : undefined
}

/** The most plans one request moves. */
export const PLANS_MOVED_LIMIT = 500

/** A request to move plans to one project. An empty `choice` is "No project". */
export type PlansMove = { ids: string[]; choice: string }

/** The move in a request body, or what is wrong with it. */
export function plansMove(body: unknown): PlansMove | { error: string } {
  const choice = projectChoice(body)
  if (choice === undefined) return { error: 'project must be a name or null' }
  const plans = (body as { plans?: unknown }).plans
  const ids = Array.isArray(plans) ? [...new Set(plans.filter((id): id is string => typeof id === 'string'))] : []
  if (ids.length === 0 || ids.length > PLANS_MOVED_LIMIT) return { error: `plans must be 1 to ${PLANS_MOVED_LIMIT} plan ids` }
  return { ids, choice }
}

/** The plans of these projects, or all of them when none is chosen. */
export function inProjects<T extends { project?: string | null }>(plans: T[], keys: string[]): T[] {
  return keys.length === 0 ? plans : plans.filter((plan) => keys.includes(keyOf(plan.project || '')))
}
