import {
  lastUsedAt,
  openQuestions,
  planActivity,
  type DashboardRange,
  type DashboardSummary,
  type PlanActivity,
} from './dashboard'
import type { PlanRecord } from './processRecord'

/** `waiting`: an open plan with a question. `active`: one with an agent at work. `finished`: executed or interrupted. */
export type DashboardFilter = 'all' | 'waiting' | 'active' | 'finished'

/** The tabs over the list, each with its count. Working is the Active status. */
export const DASHBOARD_TABS: Array<{ id: DashboardFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'active', label: 'Working' },
  { id: 'finished', label: 'Finished' },
]

const ACTIVITY_LABEL: Record<PlanActivity, string> = {
  active: 'Active',
  idle: 'Idle',
  executed: 'Executed',
  interrupted: 'Interrupted',
}

/** A row's status: Active while an agent is connected, Idle while the plan is open without one. */
export function statusLabel(plan: { status: string; agentConnected?: boolean | null }): string {
  return ACTIVITY_LABEL[planActivity(plan)]
}

export function formatWhen(ms: number | null | undefined): string {
  if (!ms) return ''
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms))
}

export function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(Number(ms) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  if (hours < 48) return `${hours}h ${minutes % 60}m`
  return `${Math.floor(hours / 24)}d ${hours % 24}h`
}

export function formatRange(summary: Pick<DashboardSummary, 'from' | 'to'>): string {
  return rangeText(summary.from, summary.to)
}

/**
 * A period's window, with the day written once when it starts and ends on the same day:
 * "Nov 15, 12:00 AM – 9:24 PM", or "Nov 10 – Nov 15, 9:24 PM" across days.
 */
export function rangeText(from: number | null | undefined, to: number | null | undefined): string {
  if (!from && !to) return ''
  const day = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
  const start = new Date(Number(from) || Number(to))
  const end = new Date(Number(to) || Number(from))
  if (start.toDateString() === end.toDateString()) return `${day.format(start)}, ${time.format(start)} – ${time.format(end)}`
  return `${day.format(start)} – ${day.format(end)}, ${time.format(end)}`
}

/** http(s) links only. Anything else is not offered as Open. */
export function safeHttpUrl(value: string | null | undefined): string {
  if (!value) return ''
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return url.href
  } catch {
    return ''
  }
}

/** How `listPlans` reads a row. The rules live in src/dashboard.ts. */
export type PlanReader<T> = { activity: (plan: T) => PlanActivity; asking: (plan: T) => number; usedAt: (plan: T) => number }

export function planReader(now: number): PlanReader<PlanRecord> {
  return { activity: planActivity, asking: openQuestions, usedAt: (plan) => lastUsedAt(plan, now) }
}

/**
 * The rows one filter shows, in the order the list draws them: plans waiting on the person, plans an
 * agent works on, idle plans, then finished runs, each newest use first.
 */
export function listPlans<T>(plans: T[], filter: DashboardFilter, read: PlanReader<T>): T[] {
  return plans
    .map((plan) => {
      const activity = read.activity(plan)
      const finished = activity === 'executed' || activity === 'interrupted'
      const waiting = !finished && read.asking(plan) > 0
      const rank = waiting ? 0 : activity === 'active' ? 1 : finished ? 3 : 2
      const shown =
        filter === 'all' || filter === activity || (filter === 'waiting' && waiting) || (filter === 'finished' && finished)
      return { plan, rank, shown, usedAt: read.usedAt(plan) }
    })
    .filter((row) => row.shown)
    .sort((left, right) => left.rank - right.rank || right.usedAt - left.usedAt)
    .map((row) => row.plan)
}

/** One section of the grouped list. An empty `key` is "No project". */
export type PlanGroup<T> = { key: string; name: string; plans: T[]; waiting: number; questions: number }

/**
 * Splits rows, already in list order, into one section per project. Capitals do not matter; the
 * section reads as its most recently used plan spells it. Sections with a question for the person
 * come first, then those with an agent at work, then newest use, then the projects in `empty`, which
 * have no plans, and "No project" is last.
 */
export function groupPlans<T extends { project?: string | null }>(plans: T[], read: PlanReader<T>, empty: string[] = []): PlanGroup<T>[] {
  const groups = new Map<string, PlanGroup<T> & { rank: number; usedAt: number }>()
  for (const plan of plans) {
    const name = plan.project || ''
    const key = name.toLowerCase()
    const activity = read.activity(plan)
    const asking = activity === 'executed' || activity === 'interrupted' ? 0 : read.asking(plan)
    const usedAt = read.usedAt(plan)
    const group = groups.get(key) || { key, name: name || 'No project', plans: [], waiting: 0, questions: 0, rank: 2, usedAt: -1 }
    if (usedAt > group.usedAt) {
      group.usedAt = usedAt
      if (name) group.name = name
    }
    group.rank = Math.min(group.rank, asking > 0 ? 0 : activity === 'active' ? 1 : 2)
    if (asking > 0) {
      group.waiting += 1
      group.questions += asking
    }
    group.plans.push(plan)
    groups.set(key, group)
  }
  for (const name of empty) {
    const key = name.toLowerCase()
    if (!groups.has(key)) groups.set(key, { key, name, plans: [], waiting: 0, questions: 0, rank: 3, usedAt: -1 })
  }
  return Array.from(groups.values()).sort(
    (left, right) => Number(!left.key) - Number(!right.key) || left.rank - right.rank || right.usedAt - left.usedAt || left.name.localeCompare(right.name),
  )
}

/** Every project a plan can move to, each once: those the server lists and those of the listed plans. */
export function projectNames(plans: Array<{ project?: string | null }>, projects: Array<{ name: string }> = []): string[] {
  const names = new Map<string, string>()
  for (const project of projects) names.set(project.name.toLowerCase(), project.name)
  for (const plan of plans) if (plan.project && !names.has(plan.project.toLowerCase())) names.set(plan.project.toLowerCase(), plan.project)
  return Array.from(names.values()).sort((left, right) => left.localeCompare(right))
}

/** A project the filter can choose. An empty `key` is "No project". */
export type ProjectChoice = { key: string; name: string }

/**
 * The projects the filter offers: those of the listed plans and those the person made, by name, then
 * "No project" when a listed plan has none. Empty when there are not two to choose between.
 */
export function projectChoices(plans: Array<{ project?: string | null }>, projects: Array<{ name: string; created?: boolean }> = []): ProjectChoice[] {
  const keys = new Set(plans.map((plan) => (plan.project || '').toLowerCase()))
  for (const project of projects) if (project.created) keys.add(project.name.toLowerCase())
  const choices = projectNames(plans, projects)
    .map((name) => ({ key: name.toLowerCase(), name }))
    .filter((choice) => keys.has(choice.key))
  if (keys.has('')) choices.push({ key: '', name: 'No project' })
  return choices.length > 1 ? choices : []
}

/** The saved keys that can still be chosen. A project that is gone does not hide the plans of the others. */
export function chosenProjects(saved: string[], choices: ProjectChoice[]): string[] {
  return choices.filter((choice) => saved.includes(choice.key)).map((choice) => choice.key)
}

/** The saved keys after a project got the name `name`, or, when it is null, after its plans went to "No project". */
export function withProjectKey(saved: string[], project: string, name: string | null): string[] {
  const from = project.toLowerCase()
  return Array.from(new Set(saved.map((key) => (key === from ? (name ?? '').toLowerCase() : key))))
}

/** The chosen projects in few words: "Garden", "2 projects". */
export function projectsText(names: string[]): string {
  return names.length === 1 ? names[0]! : `${names.length} projects`
}

/** "1 plan", "4 plans". */
export function plansText(count: number): string {
  return count === 1 ? '1 plan' : `${count} plans`
}

/** The project all these plans are in, as a key, empty for "No project". Null when they are in several. */
export function sharedProject(plans: Array<{ project?: string | null }>): string | null {
  const keys = new Set(plans.map((plan) => (plan.project || '').toLowerCase()))
  return keys.size === 1 ? Array.from(keys)[0]! : null
}

/** What is told after a move. */
export function movedText(count: number, project: string | null): string {
  const plans = count === 1 ? 'Plan' : `${count} plans`
  return project ? `${plans} moved to “${project}”.` : `${plans} moved to “No project”.`
}

/** A project's second line in the list of projects: "7 plans, used 2h ago". Both parts are already text; `used` is empty for a project without plans. */
export function projectUseText(plans: string, used: string): string {
  if (!used) return 'No plans yet'
  return `${plans}, used ${used === 'Now' ? 'now' : `${used} ago`}`
}

/** What a rename does, or a merge into `other`, the project that has the typed name. `plans` is null while unknown. */
export function renameProjectText(project: string, plans: number | null, other: string | null): string {
  if (!other) return `New plans that agents name “${project}” also go to the new name.`
  if (plans === 0) return `“${other}” is in use. “${project}” has no plans, so only its name goes away.`
  const moved = plans === 1 ? `The plan in “${project}” moves` : `All plans in “${project}” move`
  return `“${other}” is in use. ${moved} to it. To undo this, you must move the plans back one at a time.`
}

/** What a new project does before it has a plan. */
export const NEW_PROJECT_TEXT = 'The project stays on the dashboard without plans. Agents see its name too.'

/** What removing a project does, one paragraph each. `plans` is null while unknown. */
export function removeProjectText(plans: number | null): string[] {
  if (plans === 0) return ['It has no plans.']
  return [
    plans === 1 ? 'Its plan goes to “No project”. The plan is not deleted.' : `${plans === null ? 'Its plans go' : `Its ${plans} plans go`} to “No project”. No plan is deleted.`,
    'If an agent makes a new plan with this name, the project comes back.',
  ]
}

/** What this device remembers about sections: whether the list has them, and the collapsed ones by key. */
export type GroupingChoice = { on: boolean; closed: string[] }

/** The saved choice, or sections on and all open. */
export function readGrouping(): GroupingChoice {
  try {
    const saved = JSON.parse(window.localStorage.getItem('living-plan-dashboard-projects') || '{}')
    return { on: saved.on !== false, closed: Array.isArray(saved.closed) ? saved.closed.filter((key: unknown) => typeof key === 'string') : [] }
  } catch {
    return { on: true, closed: [] }
  }
}

/** A browser that refuses storage keeps the choice until the page closes. */
export function saveGrouping(choice: GroupingChoice): void {
  try {
    window.localStorage.setItem('living-plan-dashboard-projects', JSON.stringify(choice))
  } catch {
    // Nothing to save to.
  }
}

/** The time filter's choices, in the order of its menu. */
export const DASHBOARD_RANGES: Array<{ id: DashboardRange; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'day', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'month', label: 'This month' },
]

/** The empty list's line for one tab in one period, and in the chosen projects when `projects` names some. */
export function emptyPlansText(filter: DashboardFilter, range: DashboardRange = 'all', projects: string[] = []): string {
  if (projects.length > 0) return `${emptyPlansText(filter, range).slice(0, -1)} in ${projects.length === 1 ? `“${projects[0]}”` : 'these projects'}.`
  // An agent works now, so the period does not matter.
  if (filter === 'active') return 'No agent is working on a plan.'
  if (range === 'all') {
    if (filter === 'waiting') return 'No plans are waiting on you.'
    if (filter === 'finished') return 'No plans finished in the last 30 days.'
    return 'No plans yet.'
  }
  const when = { day: 'today', week: 'this week', month: 'this month' }[range]
  if (filter === 'waiting') return `No plans used ${when} are waiting on you.`
  if (filter === 'finished') return `No plans finished ${when}.`
  return `No plans used ${when}.`
}

/** The second line when there is no plan at all. */
export const EMPTY_PLANS_HINT = 'When an agent serves a plan, it shows up here. Plans that need an answer come first.'

/** A line of steps for each plan, or all the diagrams on one canvas. */
export type DashboardViewName = 'general' | 'detailed'

/** What this device showed last: the view, the period, and the keys of the chosen projects. The first visit is General with today's plans. */
export type DashboardChoice = { view: DashboardViewName; range: DashboardRange; projects: string[] }

const DASHBOARD_CHOICE = 'living-plan-progress'

function savedChoice(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(DASHBOARD_CHOICE) || '{}')
    return saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : {}
  } catch {
    // Nothing usable is saved.
    return {}
  }
}

export function readDashboardChoice(): DashboardChoice {
  const saved = savedChoice()
  // Until 2.64.0 the period was `range`, and any choice saved "all" there, also when nobody chose it.
  const period = saved.period ?? (saved.range === 'all' ? undefined : saved.range)
  return {
    view: saved.view === 'detailed' ? 'detailed' : 'general',
    range: DASHBOARD_RANGES.find((item) => item.id === period)?.id ?? 'day',
    projects: Array.isArray(saved.projects) ? saved.projects.filter((key: unknown) => typeof key === 'string') : [],
  }
}

/** Saves a part of it, and leaves out what nobody chose. A browser that refuses storage keeps the choice until the page closes. */
export function saveDashboardChoice({ range, ...choice }: Partial<DashboardChoice>): void {
  try {
    window.localStorage.setItem(DASHBOARD_CHOICE, JSON.stringify({ ...savedChoice(), ...choice, ...(range && { period: range }) }))
  } catch {
    // Nothing to save to.
  }
}

/**
 * The status line over the activity numbers once plans have loaded: the period and its window,
 * such as "Today · Nov 15, 12:00 AM – 9:24 PM". Loading, errors, and offline replace it.
 */
export function dashboardStatusLine(summary: Pick<DashboardSummary, 'label' | 'from' | 'to'>): string {
  const range = summary.from ? rangeText(summary.from, summary.to) : ''
  const label = summary.label || 'Period'
  return range ? `${label} · ${range}` : label
}

/** The review verdict a finished row reads. Empty when there was none. */
export function outcomeLabel(outcome: string | null | undefined): string {
  if (outcome === 'approve') return 'Approved'
  if (outcome === 'deny') return 'Denied'
  if (outcome === 'iterate') return 'Iterate requested'
  return ''
}

/**
 * Where a plan lives: the name of its folder, and the plan file relative to that folder (the whole
 * path when the file is elsewhere). A hosted plan has no file, so both are empty.
 */
export function planPlace(plan: { directory?: string | null; planPath?: string | null }): { folder: string; file: string } {
  const path = String(plan.planPath || '')
  if (!path) return { folder: '', file: '' }
  const directory = String(plan.directory || '').replace(/[\\/]+$/, '')
  const folder = directory.slice(Math.max(directory.lastIndexOf('/'), directory.lastIndexOf('\\')) + 1)
  const inside = directory && (path.startsWith(directory + '/') || path.startsWith(directory + '\\'))
  return { folder, file: inside ? path.slice(directory.length + 1) : path }
}

/** "2 of 9 phases". */
export function phasesText(plan: { phaseDone?: number; phaseTotal?: number }): string {
  const total = Number(plan.phaseTotal) || 0
  return total > 0 ? `${Number(plan.phaseDone) || 0} of ${total} phases` : 'No phases'
}

/** How much of a plan's ring is filled: its finished phases, or its overall progress when it has none. */
export function ringFraction(plan: { phaseDone?: number; phaseTotal?: number; completionRatio?: number }): number {
  const total = Number(plan.phaseTotal) || 0
  return total > 0 ? (Number(plan.phaseDone) || 0) / total : (Number(plan.completionRatio) || 0) / 100
}

/** "1 question", "3 questions". */
export function questionsText(count: number): string {
  return count === 1 ? '1 question' : `${count} questions`
}

/** How long ago a plan was last used: "Now", "5m", "2h", "6d". A row adds "ago" where it has room. */
export function usedAgo(usedAt: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - (Number(usedAt) || 0)) / 60_000)
  if (minutes < 1) return 'Now'
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`
}

/** How long a plan has been open, or how long its run took. `duration` is already formatted. */
export function durationPhrase(status: string, duration: string): string {
  if (status === 'running') return `Open for ${duration}`
  if (status === 'interrupted') return `Stopped after ${duration}`
  return `Ran for ${duration}`
}

/** Label and value pairs. */
export type Fact = [label: string, value: string]

/** What an open row says about its plan under the diagram. */
export type PlanSummary = {
  /** The agent or the result, then when it started. */
  lines: string[]
  /** Where a local plan lives: folder, branch, and file. Empty on the hosted app. */
  place: string
}

/** An open row's summary, leaving out what the plan does not have. */
export function planSummary(
  plan: {
    status: string
    mode?: string | null
    interactionDone?: number
    interactionTotal?: number
    executionActive?: boolean
    executionStep?: string | null
    agentConnected?: boolean | null
    filesModified?: number
    git?: { isRepo?: boolean; branch?: string | null } | null
  },
  words: {
    /** "6d ago", or empty when no agent was ever seen. */
    agentSeen: string
    verdict: string
    started: string
    /** How long a finished run took, such as "Ran for 2h 5m". */
    duration: string
    /** The published version a hosted row shows, such as "version 2". */
    version?: string
    folder?: string
    file?: string
  },
): PlanSummary {
  const running = plan.status === 'running'
  const asked = Number(plan.interactionTotal) || 0
  const files = Number(plan.filesModified) || 0
  const mode = plan.mode || 'watch'
  const join = (parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' · ')
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
  const agent = plan.agentConnected ? 'Agent connected now' : `No agent connected${words.agentSeen ? `, last seen ${words.agentSeen}` : ''}`
  return {
    lines: [
      running && plan.executionActive && plan.executionStep ? `Working on: ${plan.executionStep}` : '',
      running ? agent : join([words.verdict, words.duration]),
      join([
        words.started && `Started ${words.started}`,
        words.version && capital(words.version),
        asked > 0 && `${Number(plan.interactionDone) || 0} of ${asked} answered`,
        mode !== 'watch' && `${capital(mode)} mode`,
        files > 0 && (files === 1 ? '1 file changed' : `${files} files changed`),
      ]),
    ].filter(Boolean),
    place: join([words.folder, plan.git && plan.git.isRepo && plan.git.branch, words.file]),
  }
}

/**
 * The activity numbers. The first group is the period's, then what is open now. The hosted app has
 * no folders or git changes, so it leaves those out. `workTime` is already formatted.
 */
export function summaryFacts(
  summary: Partial<Omit<DashboardSummary, 'period' | 'label'>>,
  workTime: string,
  local: boolean,
): Fact[] {
  const count = (value: number | undefined) => (Number(value) || 0).toLocaleString()
  const facts: Fact[] = [
    ['Plans used', count(summary.plans)],
    ['Plans started', count(summary.started)],
    ['Work time', workTime],
    ['Phases done', `${count(summary.phaseDone)} of ${count(summary.phaseTotal)}`],
    ['Answers given', `${count(summary.interactionDone)} of ${count(summary.interactionTotal)}`],
  ]
  if (local) facts.push(['Files modified', count(summary.filesModified)], ['Folders', count(summary.folders)])
  facts.push(
    ['Open plans', count(summary.running)],
    ['Questions waiting', count(summary.questions)],
    ['Agents connected', `${count(summary.active)} of ${count(summary.running)}`],
  )
  return facts
}
