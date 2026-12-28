import { openQuestions, planActivity } from '../../src/dashboard.ts'
import { questionsText, ringFraction, statusLabel } from '../../src/dashboardFormat.ts'
import { progressRing } from '../../src/dashboardRows.ts'
import type { ProgressPlan } from '../../src/planSteps.ts'
import { planHref } from './planHref.ts'

/** The plan's state as the dashboard draws it, in words for a screen reader. */
export function PlanRing({ plan }: { plan: ProgressPlan }) {
  return (
    <>
      <span
        className="dash-ring"
        aria-hidden="true"
        dangerouslySetInnerHTML={{ __html: progressRing(planActivity(plan), openQuestions(plan), ringFraction(plan)) }}
      />
      <span className="dash-sr">{statusLabel(plan)}</span>
    </>
  )
}

/** A finished plan has no page to open, so its name is plain text. */
export function PlanName({ plan }: { plan: ProgressPlan }) {
  const href = planHref(plan)
  const title = plan.title || 'Untitled plan'
  return href ? (
    <a className="progress-name" href={href} title={title} draggable={false}>
      {title}
    </a>
  ) : (
    <span className="progress-name" title={title}>{title}</span>
  )
}

export function PlanQuestions({ plan }: { plan: ProgressPlan }) {
  const asking = openQuestions(plan)
  return asking > 0 ? <span className="dash-ask">{questionsText(asking)}</span> : null
}
