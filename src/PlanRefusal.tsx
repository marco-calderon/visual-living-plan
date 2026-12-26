import { AuthScreen } from './AuthScreen'

/** Why a plan page is not shown. The loaders answer with this status instead of failing. */
export type RefusalStatus = 403 | 404

export function isRefusalStatus(status: number): status is RefusalStatus {
  return status === 403 || status === 404
}

/** The page for a plan this account cannot open. It says nothing about the plan itself. */
export function PlanRefusal({ status, what }: { status: RefusalStatus; what: 'plan' | 'version' }) {
  const [title, detail] = refusalText(status, what)
  return (
    <AuthScreen title={title}>
      <p>{detail}</p>
      <a className="plan-btn plan-btn-primary" href="/dashboard">
        Back to dashboard
      </a>
    </AuthScreen>
  )
}

function refusalText(status: RefusalStatus, what: 'plan' | 'version'): [title: string, detail: string] {
  if (status === 403) return ['This plan belongs to another account', 'Only the account that owns a plan can open it. To see it, sign in with that account.']
  if (what === 'version') return ['Version not found', 'This version of the plan is not saved. Only the latest versions of a plan are kept.']
  return ['Plan not found', 'There is no plan at this address. Check the link, or find the plan on your dashboard.']
}
