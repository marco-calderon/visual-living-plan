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

/**
 * The project a plan belongs to. The person's choice on the dashboard wins, where an empty choice
 * means "No project". Then the plan's own `project`, then the Git repository it is in.
 */
export function planProject(plan: { choice?: unknown; source?: unknown; repo?: string | null }): string | null {
  if (typeof plan.choice === 'string') return projectName(plan.choice)
  return projectName(plan.source) ?? projectName(plan.repo)
}

/** The choice in a "Move to project" request: a name, or an empty one for "No project". Undefined when the body is not one. */
export function projectChoice(body: unknown): string | undefined {
  if (!body || typeof body !== 'object' || !('project' in body)) return undefined
  if (body.project === null) return ''
  return typeof body.project === 'string' ? (projectName(body.project) ?? '') : undefined
}

/** Each project once, whatever its capitals, in alphabetical order. The first spelling given is kept. */
export function distinctProjects(names: Array<string | null | undefined>): string[] {
  const found = new Map<string, string>()
  for (const name of names) if (name && !found.has(name.toLowerCase())) found.set(name.toLowerCase(), name)
  return [...found.values()].sort((left, right) => left.localeCompare(right))
}
