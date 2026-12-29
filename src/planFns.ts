import { createServerFn } from '@tanstack/react-start'
import { getRequest, setResponseStatus } from '@tanstack/react-start/server'
import { reportError } from './host/reportError.ts'
import { isRefusalStatus } from './PlanRefusal.tsx'

const SAMPLE_ID = 'rate-limit-sample'

export type AccountPayload = {
  user: { id: string; email: string; name: string; tier: string }
  settings: {
    accent: string
    pageWidth: 'default' | 'wide' | 'full'
    diffsTheme: string
    wrapCode: boolean
    updatedAt?: number
  }
  accounts: Array<{ providerId: string }>
  plans: Array<{ id: string; title: string; mode: string }>
}

export type HistoryPayload = {
  title: string
  planId: string
  name: string
  versions: Array<{ seq: number; title: string; createdAt: number }>
}

async function workerAndEnv() {
  return Promise.all([import('./host/app.ts'), import('cloudflare:workers')])
}

/** The host's answer for a page. It logs what it throws, so a failure becomes an answer here and Start does not log it again. */
async function pageAnswer(load: () => Promise<Response>): Promise<Response> {
  return load().catch(() => new Response('This page could not be loaded.', { status: 500 }))
}

/** A page that did not load. The status is also that of the page, or of this call from inside the app. */
async function notLoaded(response: Response) {
  if (isRefusalStatus(response.status) || response.status >= 500) setResponseStatus(response.status)
  return { ok: false as const, status: response.status, message: await response.text() }
}

export const loadAccount = createServerFn({ method: 'GET' }).handler(async () => {
  const request = getRequest()
  const [{ handleHostRequest }, { env }] = await workerAndEnv()
  const response = await handleHostRequest(
    new Request(new URL('/api/account?plans=none', request.url), {
      headers: { cookie: request.headers.get('cookie') ?? '' },
    }),
    env,
  )
  if (!response.ok) {
    return { ok: false as const, status: response.status, message: await response.text() }
  }
  const account = (await response.json()) as AccountPayload
  return { ok: true as const, account }
})

export const loadPlan = createServerFn({ method: 'GET' })
  .validator((planId: string) => planId)
  .handler(async ({ data: planId }) => {
    const request = getRequest()
    const [{ hostedPlanPage }, { env }] = await workerAndEnv()
    const response = await pageAnswer(() => hostedPlanPage(request, env, planId))
    if (!response.ok) return notLoaded(response)
    const page = (await response.json()) as {
      title: string
      source: string
      mode: string
      responses: unknown
      comments: unknown
      review: unknown
      owner: boolean
      email: string
      name?: string
      accent: string
      pageWidth: 'default' | 'wide' | 'full'
      diffsTheme: string
      wrapCode: boolean
      execution?: { active?: boolean } | null
    }
    return { ok: true as const, page: { ...page, bootstrap: await workflowBootstrap(page.source, page.execution, page.responses) } }
  })

async function workflowBootstrap(source: string, execution?: { active?: boolean } | null, responses?: unknown): Promise<string> {
  try {
    const [{ parsePlan }, { createIdleExecutionState }, { buildExpectedGraph }] = await Promise.all([
      import('./parse.ts'),
      import('./execution.ts'),
      import('./expectedWorkflow.ts'),
    ])
    const plan = parsePlan(source)
    const state = { ...createIdleExecutionState(), ...(execution ?? {}), planned: buildExpectedGraph(plan, undefined, answeredIds(responses)) }
    return JSON.stringify(state).replaceAll('<', '\\u003c')
  } catch (error) {
    reportError('Workflow bootstrap failed', error)
    return JSON.stringify({ active: Boolean(execution?.active) }).replaceAll('<', '\\u003c')
  }
}

/** Interaction ids that have a response, from a responses map or list. */
function answeredIds(responses: unknown): string[] {
  if (Array.isArray(responses)) {
    return responses.flatMap((entry) => (entry && typeof (entry as { id?: unknown }).id === 'string' ? [(entry as { id: string }).id] : []))
  }
  return responses && typeof responses === 'object' ? Object.keys(responses) : []
}

export const planBootstrap = createServerFn({ method: 'POST' })
  .validator((source: string) => source)
  .handler(async ({ data }) => ({ bootstrap: await workflowBootstrap(data) }))

export const openSample = createServerFn({ method: 'POST' }).handler(async () => {
  const request = getRequest()
  const [{ handleHostRequest }, { env }] = await workerAndEnv()
  const sampleModule = await import('../examples/rate-limit.plan.md?raw')
  const response = await handleHostRequest(
    new Request(new URL('/api/plans', request.url), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: request.headers.get('cookie') ?? '',
      },
      body: JSON.stringify({
        cloudId: SAMPLE_ID,
        title: 'Rate limiting rollout',
        markdown: sampleModule.default,
        mode: 'watch',
      }),
    }),
    env,
  )
  if (!response.ok) {
    return { ok: false as const, status: response.status, message: await response.text() }
  }
  const body = (await response.json()) as { plan: { id: string } }
  return { ok: true as const, id: body.plan.id }
})

export type PlanVersionPage = {
  planId: string
  seq: number
  title: string
  source: string
  createdAt: number
  email: string
  name: string
  accent: string
  pageWidth: 'default' | 'wide' | 'full'
  diffsTheme: string
  wrapCode: boolean
}

/** One saved version of a plan, rendered read-only. */
export const loadPlanVersion = createServerFn({ method: 'GET' })
  .validator((input: { planId: string; seq: string }) => input)
  .handler(async ({ data }) => {
    const request = getRequest()
    const [{ hostedPlanVersionPage }, { env }] = await workerAndEnv()
    const response = await pageAnswer(() => hostedPlanVersionPage(request, env, data.planId, data.seq))
    if (!response.ok) return notLoaded(response)
    const page = (await response.json()) as PlanVersionPage
    return { ok: true as const, page: { ...page, bootstrap: await workflowBootstrap(page.source) } }
  })
