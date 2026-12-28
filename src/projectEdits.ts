import type { ProjectSummary } from './planProject'

/**
 * How a dashboard's rows look after the person moves plans or changes a project, until the next
 * read confirms it. Every function here is self-contained: the local script inlines it with `toString()`.
 */

export type ProjectBody<P extends { id: string; project?: string | null }> = {
  plans: P[]
  /** Every project, also those without a plan in the period. Absent on answers saved before 2.53. */
  projects?: ProjectSummary[]
}

/** The body with these plans in `project`, or in none when it is null. */
export function withMovedPlans<P extends { id: string; project?: string | null }, B extends ProjectBody<P>>(body: B, ids: string[], project: string | null): B {
  const counts = new Map((body.projects || []).map((entry) => [entry.name.toLowerCase(), { ...entry }]))
  for (const id of new Set(ids)) {
    const plan = body.plans.find((row) => row.id === id)
    if (!plan) continue
    const from = counts.get((plan.project || '').toLowerCase())
    if (from) from.plans -= 1
    if (!project) continue
    const to = counts.get(project.toLowerCase())
    if (to) to.plans += 1
    else counts.set(project.toLowerCase(), { name: project, plans: 1, lastUsedAt: null, created: false })
  }
  return {
    ...body,
    plans: body.plans.map((row) => (ids.includes(row.id) ? { ...row, project } : row)),
    projects: Array.from(counts.values()).filter((entry) => entry.created || entry.plans > 0),
  }
}

/** The body after a project got a new name, joined the project that has it, or was removed. */
export function withRenamedProject<P extends { id: string; project?: string | null }, B extends ProjectBody<P>>(body: B, project: string, name: string | null): B {
  const from = project.toLowerCase()
  const to = (name || '').toLowerCase()
  const old = (body.projects || []).find((entry) => entry.name.toLowerCase() === from)
  const projects = (body.projects || []).filter((entry) => entry.name.toLowerCase() !== from)
  const other = projects.find((entry) => entry.name.toLowerCase() === to)
  return {
    ...body,
    plans: body.plans.map((row) => ((row.project || '').toLowerCase() === from ? { ...row, project: name } : row)),
    projects: !name || !old ? projects : other ? projects.map((entry) => (entry === other ? { ...entry, plans: entry.plans + old.plans } : entry)) : [...projects, { ...old, name }],
  }
}

/** The body with a project that has no plans yet. */
export function withNewProject<P extends { id: string; project?: string | null }, B extends ProjectBody<P>>(body: B, name: string): B {
  return { ...body, projects: [...(body.projects || []), { name, plans: 0, lastUsedAt: null, created: true }] }
}
