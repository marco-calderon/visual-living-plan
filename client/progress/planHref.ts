import { safeHttpUrl } from '../../src/dashboardFormat.ts'
import type { ProgressPlan } from '../../src/planSteps.ts'

/** The plan's page. Empty for a finished plan, which has none to open. */
export function planHref(plan: ProgressPlan): string {
  return plan.status === 'running' ? safeHttpUrl(plan.url) : ''
}
