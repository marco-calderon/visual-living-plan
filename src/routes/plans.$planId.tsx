import { createFileRoute, redirect } from '@tanstack/react-router'
import { PlanRefusal, isRefusalStatus } from '../PlanRefusal.tsx'
import { PlanShell } from '../PlanShell.tsx'
import { loadPlan } from '../planFns.ts'

export const Route = createFileRoute('/plans/$planId')({
  loader: async ({ params }) => {
    const result = await loadPlan({ data: params.planId })
    if (!result.ok) {
      if (result.status === 401) {
        throw redirect({
          to: '/login',
          search: { next: `/plans/${params.planId}` },
        })
      }
      if (isRefusalStatus(result.status)) return { refused: result.status }
      throw new Error(result.message)
    }
    return { page: result.page }
  },
  // Opening settings only changes the search. Keep the loaded page.
  shouldReload: ({ cause }) => cause !== 'stay',
  component: CloudPlanPage,
})

type LoadedPage = Extract<Awaited<ReturnType<typeof loadPlan>>, { ok: true }>['page']

function jsonScript(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c')
}

function CloudPlanPage() {
  const loaded = Route.useLoaderData()
  if (loaded.refused) return <PlanRefusal status={loaded.refused} what="plan" />
  return <LoadedPlanPage page={loaded.page} />
}

function LoadedPlanPage({ page }: { page: LoadedPage }) {
  const { planId } = Route.useParams()
  const running = Boolean(page.execution?.active)
  const boot = {
    source: page.source,
    title: page.title,
    responses: page.responses ?? {},
    // Forms open locked while a run is live.
    locked: running,
    snapshots: [],
    headSnapshotId: null,
  }

  return (
    <PlanShell
      title={page.title}
      source={page.source}
      mode={page.mode}
      host="cloud"
      pageWidth={page.pageWidth}
      accent={page.accent}
      diffsTheme={page.diffsTheme}
      wrapCode={page.wrapCode}
      accountLabel={page.owner ? page.name || page.email : undefined}
      owner={page.owner}
      basePath={`/plans/${planId}`}
      transport="websocket"
      bootstrap={page.bootstrap}
      executionActive={running}
      reviewDecision={(page.review as { decision?: string } | null)?.decision}
    >
      <script type="application/json" id="living-plan-mdx" dangerouslySetInnerHTML={{ __html: jsonScript(boot) }} />
      <script type="application/json" id="living-plan-comments" dangerouslySetInnerHTML={{ __html: jsonScript(page.comments ?? []) }} />
      <script type="application/json" id="living-plan-review" dangerouslySetInnerHTML={{ __html: jsonScript(page.review ?? null) }} />
    </PlanShell>
  )
}
