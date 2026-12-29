import { reportError } from './reportError'

export type AccountNamespace = {
  idFromName(name: string): unknown
  get(id: unknown): { fetch(request: Request): Promise<Response> }
}

export type LiveEnv = { DB?: D1Database; ACCOUNTS?: AccountNamespace }

function accountStub(env: LiveEnv, userId: string) {
  return env.ACCOUNTS?.get(env.ACCOUNTS.idFromName(userId))
}

/** Opens the live connection of a page. The caller has checked that `userId` is signed in. */
export async function connectAccount(env: LiveEnv, userId: string, request: Request): Promise<Response> {
  const stub = accountStub(env, userId)
  if (!stub) return new Response('Live changes are not available.', { status: 503 })
  return stub.fetch(new Request('https://account.internal/live', { headers: { upgrade: request.headers.get('upgrade') ?? '' } }))
}

/**
 * Tells the open pages of an account that a plan changed. Call it after the last D1 write of a
 * change, because the pages read at once. A failure never fails the write: the page reads the
 * change when it connects again or someone comes back to it.
 */
export async function announceAccount(env: LiveEnv, userId: string): Promise<void> {
  try {
    await accountStub(env, userId)?.fetch(new Request('https://account.internal/changed', { method: 'POST' }))
  } catch (error) {
    reportError('Live plan change failed', error)
  }
}

/** The same, for a caller that knows only the plan. */
export async function announcePlan(env: LiveEnv, planId: string): Promise<void> {
  if (!env.ACCOUNTS || !env.DB) return
  try {
    const row = await env.DB.prepare('SELECT user_id FROM plans WHERE id = ?').bind(planId).first<{ user_id: string | null }>()
    if (row?.user_id) await announceAccount(env, row.user_id)
  } catch (error) {
    reportError('Live plan change failed', error)
  }
}
