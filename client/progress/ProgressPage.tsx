import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, LayoutDashboard, List, RefreshCcw, Workflow } from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import { lastUsedAt, planActivity } from '../../src/dashboard.ts'
import {
  DASHBOARD_TABS,
  EMPTY_PLANS_HINT,
  formatWhen,
  groupPlans,
  listPlans,
  phasesText,
  planReader,
  plansText,
  questionsText,
  usedAgo,
  type DashboardFilter,
  type PlanGroup,
} from '../../src/dashboardFormat.ts'
import { refreshOnReturn } from '../../src/dashboardPoll.ts'
import type { PlanStep, PlanSteps, ProgressPayload, ProgressPlan } from '../../src/planSteps.ts'
import { StatusIcon, statusLabel } from '../execution-canvas/adapters/reactFlow/StatusIcon.tsx'
import { Button } from '../ui/button.tsx'
import { useMinute } from '../useMinute.ts'
import { useWindowActive } from '../useWindowActive.ts'
import { PlanName, PlanQuestions, PlanRing } from './PlanName.tsx'
import { currentStep, nowText, stepAsks, stepColumns, stepsDone } from './stepLine.ts'
import '../execution.css'
import './progress.css'

const loadDiagrams = () => import('./diagrams.ts')
const PlanDiagram = lazy(() => loadDiagrams().then((module) => ({ default: module.PlanDiagram })))
const ProgressBoard = lazy(() => loadDiagrams().then((module) => ({ default: module.ProgressBoard })))

export type ProgressRead = { body: ProgressPayload; savedAt: number; offline: boolean }

export type ProgressPageProps = {
  /** Network first, then this device's copy. Throws only when neither is there. */
  read: () => Promise<ProgressRead>
  /** This device's copy, shown before the network answers. */
  saved?: () => Promise<ProgressRead | null>
  /** Reads again this often while the page is in use. Without it, `watch` says when. */
  refreshMs?: number
  /** Calls `read` when a plan changed, until the returned function is called. `read` answers false when it did not reach the host. */
  watch?: (read: () => Promise<boolean>) => () => void
  /** The page's title bar around these controls. */
  bar: (controls: ReactNode) => ReactNode
}

type ProgressView = 'general' | 'detailed'
type Choice = { view: ProgressView; closed: string[] }

const QUERY_KEY = ['plan-progress'] as const
const CHOICE_KEY = 'living-plan-progress'

/** While plans are measured for the first time, the page reads again this soon. */
const MEASURING_MS = 1500

function readChoice(): Choice {
  try {
    const value = JSON.parse(window.localStorage.getItem(CHOICE_KEY) || '{}') as { view?: unknown; closed?: unknown }
    return {
      view: value.view === 'detailed' ? 'detailed' : 'general',
      closed: Array.isArray(value.closed) ? value.closed.filter((key): key is string => typeof key === 'string') : [],
    }
  } catch {
    return { view: 'general', closed: [] }
  }
}

function saveChoice(choice: Choice): void {
  try {
    window.localStorage.setItem(CHOICE_KEY, JSON.stringify(choice))
  } catch {
    // A browser that refuses storage keeps the choice until the page closes.
  }
}

function emptyText(filter: DashboardFilter): string {
  if (filter === 'waiting') return 'No plans are waiting on you.'
  if (filter === 'active') return 'No agent is working on a plan.'
  if (filter === 'finished') return 'No plans finished in the last 30 days.'
  return 'No plans yet.'
}

/** How far every plan is, by project: a line of steps for each plan, or all the diagrams on one canvas. */
export function ProgressPage({ read, saved, refreshMs, watch, bar }: ProgressPageProps) {
  const queryClient = useQueryClient()
  const [choice, setChoice] = useState<Choice>({ view: 'general', closed: [] })
  // The server cannot read this device's choice.
  useLayoutEffect(() => setChoice(readChoice()), [])
  const [filter, setFilter] = useState<DashboardFilter>('all')
  const [opened, setOpened] = useState<string[]>([])
  const [refreshing, setRefreshing] = useState(false)

  const dataUpdatedAt = useRef(0)
  const active = useWindowActive(() => {
    if (refreshMs && navigator.onLine && refreshOnReturn(dataUpdatedAt.current, Date.now())) void queryClient.refetchQueries({ queryKey: QUERY_KEY })
  })
  /** Plans left to measure at the last read. The quick reads stop when the number does not go down. */
  const left = useRef(Number.POSITIVE_INFINITY)
  const quick = useRef(false)
  const progress = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      // A read that fails waits as long as any other.
      quick.current = false
      const result = await read()
      quick.current = result.body.measuring > 0 && result.body.measuring < left.current
      left.current = result.body.measuring || Number.POSITIVE_INFINITY
      return result
    },
    refetchInterval: () => (navigator.onLine && active ? (quick.current ? MEASURING_MS : (refreshMs ?? false)) : false),
    // useWindowActive or `watch` refreshes when someone comes back.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    networkMode: 'always',
  })
  dataUpdatedAt.current = progress.dataUpdatedAt
  useEffect(
    () =>
      watch?.(async () => {
        await queryClient.refetchQueries({ queryKey: QUERY_KEY }, { throwOnError: true })
        return queryClient.getQueryData<ProgressRead>(QUERY_KEY)?.offline === false
      }),
    [queryClient, watch],
  )
  useMinute()

  useEffect(() => {
    let cancelled = false
    void saved?.().then((copy) => {
      if (cancelled || !copy || queryClient.getQueryData(QUERY_KEY)) return
      // updatedAt 0 keeps it stale, so the network read in flight still replaces it.
      queryClient.setQueryData<ProgressRead>(QUERY_KEY, copy, { updatedAt: 0 })
    })
    return () => {
      cancelled = true
    }
  }, [queryClient, saved])

  async function refresh() {
    if (refreshing) return
    setRefreshing(true)
    try {
      await progress.refetch()
    } finally {
      setRefreshing(false)
    }
  }

  function choose(next: Partial<Choice>) {
    const merged = { ...choice, ...next }
    setChoice(merged)
    saveChoice(merged)
  }

  const body = progress.data?.body
  const plans = useMemo(() => body?.plans ?? [], [body])
  const now = Date.now()
  const reader = planReader(now)
  const groups = groupPlans(listPlans(plans, filter, reader), reader)
  // The canvas always has every plan. It is laid out again only when the plans change.
  const board = useMemo(() => {
    const read = planReader(Date.now())
    return groupPlans(listPlans(plans, 'all', read), read)
  }, [plans])
  const notice = progress.data?.offline
    ? `Offline · updated ${formatWhen(progress.data.savedAt)}`
    : body && progress.isError
      ? 'Could not refresh. This page may be out of date.'
      : ''
  const detailed = choice.view === 'detailed' && plans.length > 0

  const views = (
    <div className="progress-views" role="group" aria-label="View">
      <button type="button" aria-pressed={choice.view === 'general'} onClick={() => choose({ view: 'general' })}>
        <List aria-hidden="true" />
        General
      </button>
      <button
        type="button"
        aria-pressed={choice.view === 'detailed'}
        onPointerEnter={() => void loadDiagrams().catch(() => undefined)}
        onClick={() => choose({ view: 'detailed' })}
      >
        <Workflow aria-hidden="true" />
        Detailed
      </button>
    </div>
  )

  return (
    <div className="progress-page">
      {bar(
        <>
          <button
            type="button"
            className="dash-icon-btn"
            aria-label={refreshing ? 'Refreshing' : 'Refresh'}
            title="Refresh"
            aria-busy={refreshing || undefined}
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            <RefreshCcw aria-hidden="true" />
          </button>
          <a className="titlebar-action progress-home" href="/dashboard">
            <LayoutDashboard aria-hidden="true" />
            <span>Dashboard</span>
          </a>
        </>,
      )}
      {detailed ? (
        <main className="progress-detailed">
          <h2 className="dash-sr">Diagrams of all plans</h2>
          <div className="progress-float">
            {views}
            {notice ? (
              <p className="progress-float-notice" role="status">
                {notice}
              </p>
            ) : null}
          </div>
          <Suspense fallback={<p className="progress-loading">Loading the diagrams…</p>}>
            <ProgressBoard groups={board} />
          </Suspense>
        </main>
      ) : (
        <main className="progress-general">
          <div className="progress-bar">
            <div className="dash-tabs" role="group" aria-label="Show plans">
              {DASHBOARD_TABS.map((tab) => (
                <button key={tab.id} type="button" className="dash-tab" aria-pressed={filter === tab.id} onClick={() => setFilter(tab.id)}>
                  {tab.label} {body ? <span>{listPlans(plans, tab.id, reader).length}</span> : null}
                </button>
              ))}
            </div>
            {views}
          </div>
          {notice ? (
            <p className="dash-notice" role="status">
              {notice}
            </p>
          ) : null}
          {!body && progress.isError ? (
            <div className="dash-empty">
              <p>Could not read the progress of your plans.</p>
              <Button type="button" variant="secondary" onClick={() => void refresh()}>
                Try again
              </Button>
            </div>
          ) : !body ? (
            <p className="progress-loading" role="status">
              Loading plans…
            </p>
          ) : groups.length === 0 ? (
            <div className="dash-empty">
              <p>{emptyText(filter)}</p>
              {plans.length === 0 ? <p>{EMPTY_PLANS_HINT}</p> : null}
            </div>
          ) : (
            groups.map((group) => (
              <ProjectSection
                key={group.key}
                group={group}
                open={!choice.closed.includes(group.key)}
                onToggle={() =>
                  choose({ closed: choice.closed.includes(group.key) ? choice.closed.filter((key) => key !== group.key) : [...choice.closed, group.key] })
                }
              >
                {group.plans.map((plan) => (
                  <PlanLine
                    key={plan.id}
                    plan={plan}
                    now={now}
                    open={opened.includes(plan.id)}
                    onToggle={() => setOpened((ids) => (ids.includes(plan.id) ? ids.filter((id) => id !== plan.id) : [...ids, plan.id]))}
                  />
                ))}
              </ProjectSection>
            ))
          )}
          {groups.length > 0 && (filter === 'all' || filter === 'finished') ? <p className="dash-footnote">Finished plans stay here for 30 days.</p> : null}
        </main>
      )}
    </div>
  )
}

/** A project's name and its plans. Collapsed, it still says how many questions wait inside. */
function ProjectSection({ group, open, onToggle, children }: { group: PlanGroup<ProgressPlan>; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className="progress-project" aria-label={group.name}>
      <div className="dash-group">
        <h2>
          <button type="button" className="dash-group-toggle" aria-expanded={open} onClick={onToggle}>
            <span className="dash-group-name">{group.name}</span>
            <span className="dash-group-count" aria-hidden="true">
              {group.plans.length}
            </span>
            <span className="dash-sr">{plansText(group.plans.length)}</span>
            {!open && group.questions > 0 ? <span className="dash-ask">{questionsText(group.questions)}</span> : null}
            <span className="dash-group-chevron" aria-hidden="true">
              <ChevronDown />
            </span>
          </button>
        </h2>
      </div>
      {open ? <ul className="progress-plans">{children}</ul> : null}
    </section>
  )
}

/** One plan: its name, its steps as a line of icons, and under it, when open, its diagram. */
function PlanLine({ plan, now, open, onToggle }: { plan: ProgressPlan; now: number; open: boolean; onToggle: () => void }) {
  const steps = plan.steps?.nodes.length ? plan.steps : null
  const title = plan.title || 'Untitled plan'
  const used = usedAgo(lastUsedAt(plan, now), now)
  const id = `progress-steps-${plan.id}`

  function onRowClick(event: MouseEvent<HTMLElement>) {
    if (!steps || (event.target instanceof Element && event.target.closest('a, button'))) return
    // The end of a text selection is not a click on the row.
    if (window.getSelection()?.toString()) return
    onToggle()
  }

  return (
    <li className="progress-plan" data-open={open && steps ? '' : undefined}>
      <div className="progress-line" onClick={onRowClick} data-steps={steps ? '' : undefined}>
        <div className="progress-who">
          <PlanRing plan={plan} />
          <PlanName plan={plan} />
          <p>
            <PlanQuestions plan={plan} />
            <span className="progress-meta">
              {steps ? `${stepsDone(steps)} of ${steps.nodes.length}` : phasesText(plan)} · {used}
            </span>
          </p>
        </div>
        {steps ? <StepLine plan={plan} steps={steps} /> : <p className="progress-none">{plan.steps ? 'This plan has no steps.' : 'The steps are not read yet.'}</p>}
        {steps ? (
          <button
            type="button"
            className="dash-chevron"
            aria-label={`Diagram of ${title}`}
            aria-expanded={open}
            aria-controls={id}
            onPointerEnter={() => void loadDiagrams().catch(() => undefined)}
            onClick={onToggle}
          >
            <ChevronDown aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div id={id}>
        {open && steps ? (
          <Suspense fallback={<p className="progress-loading">Loading the diagram…</p>}>
            <PlanDiagram plan={plan} steps={steps} />
          </Suspense>
        ) : null}
      </div>
    </li>
  )
}

/** With more steps than this, a name has no room to be read. */
const NAMED_COLUMNS = 10

/** More steps than this side by side show as a number. */
const COLUMN_ICONS = 3

/** The steps of a column that show, and the rest. The current step, one that stopped, and a question come before the others. */
function columnParts(column: PlanStep[], current: PlanStep | undefined, open: boolean): { shown: PlanStep[]; rest: PlanStep[] } {
  if (column.length <= COLUMN_ICONS) return { shown: column, rest: [] }
  const rank = (step: PlanStep) => (step === current ? 0 : step.status === 'failed' || step.status === 'blocked' ? 1 : stepAsks(step, open) ? 2 : 3)
  const kept = new Set([...column].sort((a, b) => rank(a) - rank(b)).slice(0, COLUMN_ICONS))
  return { shown: column.filter((step) => kept.has(step)), rest: column.filter((step) => !kept.has(step)) }
}

/** The steps as icons on one line. Steps that can run at the same time stand together. */
function StepLine({ plan, steps }: { plan: ProgressPlan; steps: PlanSteps }) {
  const columns = useMemo(() => stepColumns(steps), [steps])
  const activity = planActivity(plan)
  const open = activity === 'active' || activity === 'idle'
  const current = currentStep(steps, open)
  const { lead, step } = nowText(plan, steps)
  const parts = columns.map((column) => columnParts(column, current, open))
  // A long line scrolls sideways inside its row, and opens on the step the plan is at.
  const line = useRef<HTMLOListElement>(null)
  useLayoutEffect(() => {
    const list = line.current
    const at = list?.querySelector<HTMLElement>('li[data-now]')
    if (list && at) list.scrollLeft = at.offsetLeft - list.clientWidth / 2
  }, [])
  return (
    <div className="progress-steps" data-many={columns.length > NAMED_COLUMNS ? '' : undefined}>
      <ol ref={line}>
        {columns.map((column, index) => (
          <li
            key={column[0]!.id}
            data-reached={index > 0 && columns[index - 1]!.every((before) => before.status === 'done') ? '' : undefined}
            data-now={current && column.includes(current) ? '' : undefined}
            style={{ '--icons': parts[index]!.shown.length + (parts[index]!.rest.length > 0 ? 1 : 0) } as CSSProperties}
          >
            {parts[index]!.shown.map((each) => {
              const asks = stepAsks(each, open)
              return (
                <span className="progress-step" data-status={asks ? 'asks' : each.status} data-now={each === current ? '' : undefined} key={each.id} title={each.label}>
                  <StatusIcon status={asks ? 'asks' : each.status} />
                  <span className="progress-step-name">
                    {each.label}
                    <span className="dash-sr">, {asks ? 'waiting for you' : statusLabel(each.status).toLowerCase()}</span>
                  </span>
                </span>
              )
            })}
            {parts[index]!.rest.length > 0 ? (
              <span className="progress-step-more" title={parts[index]!.rest.map((each) => each.label).join('\n')}>
                <span aria-hidden="true">+{parts[index]!.rest.length}</span>
                <span className="dash-sr">{parts[index]!.rest.map((each) => `${each.label}, ${stepAsks(each, open) ? 'waiting for you' : statusLabel(each.status).toLowerCase()}`).join('; ')}</span>
              </span>
            ) : null}
          </li>
        ))}
      </ol>
      <p className="progress-now">
        {lead}
        {step ? (
          <>
            : <strong>{step}</strong>
          </>
        ) : null}
      </p>
    </div>
  )
}
