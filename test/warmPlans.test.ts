import { afterEach, beforeEach, expect, test } from 'bun:test'
import type { OfflineHandle } from '../client/offline/engine.ts'

const realFetch = globalThis.fetch
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
let asked: string[] = []
let seq = 7
let signedIn = true
let cataloged: unknown[] = []

beforeEach(() => {
  asked = []
  signedIn = true
  cataloged = []
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true })
  globalThis.fetch = (async (url: string) => {
    asked.push(url)
    if (!signedIn) return new Response('Sign in required', { status: 401 })
    const account = 'ada'
    return Response.json({ account, seq, full: !url.includes('after='), plans: [], agents: [], removed: [], created: [], measuring: 0 })
  }) as unknown as typeof fetch
})

afterEach(() => {
  globalThis.fetch = realFetch
  if (realNavigator) Object.defineProperty(globalThis, 'navigator', realNavigator)
})

/** A page's own module, as after a page load. */
let loads = 0
const loadPage = () => import(`../client/offline/warmPlans.ts?load=${(loads += 1)}`) as Promise<typeof import('../client/offline/warmPlans.ts')>

function store(keeps: boolean): OfflineHandle {
  const rows = new Map<string, { id: string; payload: unknown; savedAt: number }>()
  return {
    available: true,
    dashboard: (id: string) => rows.get(id) ?? null,
    rememberDashboard: (id: string, payload: unknown) => keeps && rows.set(id, { id, payload, savedAt: Date.now() }),
    catalog: () => [],
    rememberCatalog: (rows: unknown) => cataloged.push(rows),
    account: () => ({ id: 'me' }),
    noteNetwork: () => undefined,
  } as unknown as OfflineHandle
}

const FULL = '/api/account/changes'
const AFTER = '/api/account/changes?account=ada&after=7'

test('a page whose store keeps nothing still asks only for the changes', async () => {
  const page = await loadPage()
  const broken = store(false)
  await page.syncPlans(broken, 'ada')
  await page.syncPlans(broken, 'ada')
  expect(asked).toEqual([FULL, AFTER])
  expect(page.savedPlans(broken, 'ada')?.copy.seq).toBe(7)
})

test('a store that throws does not lose the answer', async () => {
  const page = await loadPage()
  const broken = { ...store(true), rememberDashboard: () => { throw new Error('The collection is in an error state') } } as OfflineHandle
  expect((await page.syncPlans(broken, 'ada')).copy.seq).toBe(7)
  await page.syncPlans(broken, 'ada')
  expect(asked).toEqual([FULL, AFTER])
})

test('a page without a store asks only for the changes after its first read', async () => {
  const page = await loadPage()
  await page.syncPlans(null, 'ada')
  await page.syncPlans(null, 'ada')
  expect(asked).toEqual([FULL, AFTER])
})

test('the copy of another account is not used', async () => {
  const page = await loadPage()
  await page.syncPlans(store(false), 'ada')
  expect(page.savedPlans(null, 'grace')).toBeNull()
})

test('a newer copy that another tab stored wins over the one in memory', async () => {
  const page = await loadPage()
  const shared = store(true)
  await page.syncPlans(shared, 'ada')
  const copy = page.savedPlans(shared, 'ada')!.copy
  shared.rememberDashboard('plans', { ...copy, seq: 9 })
  const row = shared.dashboard('plans')!
  row.savedAt += 1000
  expect(page.savedPlans(shared, 'ada')?.copy.seq).toBe(9)
})

test('a sign-out in another tab leaves nothing behind: the store stays empty and the copy in memory goes', async () => {
  const page = await loadPage()
  await page.syncPlans(store(true), 'ada')
  cataloged = []
  signedIn = false
  const cleared = store(true)
  await page.syncOwnedPlans(cleared)
  expect(cataloged).toEqual([])
  expect(cleared.dashboard('plans')).toBeNull()
  expect(page.savedPlans(cleared)).toBeNull()
})
