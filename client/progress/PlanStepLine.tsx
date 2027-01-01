import { useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react'
import { planActivity } from '../../src/dashboard.ts'
import type { PlanStep, PlanSteps, ProgressPlan } from '../../src/planSteps.ts'
import { StatusIcon, statusLabel } from '../execution-canvas/adapters/reactFlow/StatusIcon.tsx'
import { currentStep, nowText, stepAsks, stepColumns } from '../../src/stepLine.ts'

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
export function StepLine({ plan, steps }: { plan: ProgressPlan; steps: PlanSteps }) {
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
                <span className="progress-step" data-status={asks ? 'asks' : each.status} data-step={each.id} data-now={each === current ? '' : undefined} key={each.id} title={each.label}>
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
