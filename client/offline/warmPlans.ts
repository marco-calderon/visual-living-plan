import {
  catalogFromOwned,
  dashboardFetchDue,
  planPageCacheReady,
  plansToWarm,
  type CatalogRow,
  type PlanSnapshot,
  type WarmPlan,
} from '../../src/offlineSync.ts'
import { applyChanges, changesPath, readPlanCopy, type PlanChanges, type PlanCopy } from '../../src/planSync.ts'
import { SHELL_CACHE_NAME } from '../../src/shellCache.ts'
import { SignedOut } from '../liveAccount.ts'
import type { OfflineHandle } from './engine.ts'

/** The account's plans on this device, in the store's `dashboards` rows. */
const PLANS_KEY = 'plans'

/** `savedAt` is when the server last answered. */
export type PlansRead = { copy: PlanCopy; savedAt: number; offline: boolean }

let warming = false
let warmAgain = false

export function warmingAllowed(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (connection?.saveData) return false
  if (typeof window !== 'undefined' && window.isSecureContext === false) return false
  return true
}

/**
 * The last read of this page. A browser without a device store has only this. A phone that stops the
 * page in the background can leave a store that keeps nothing, and then this copy goes on.
 */
let latest: PlansRead | null = null

/** The copy in the device store. */
function storedPlans(engine: OfflineHandle | null): Pick<PlansRead, 'copy' | 'savedAt'> | null {
  const row = engine?.dashboard(PLANS_KEY)
  const copy = readPlanCopy(row?.payload)
  return row && copy ? { copy, savedAt: row.savedAt } : null
}

/** This device's copy, or null when it has none. With `account`, also null when it is the copy of someone else. */
export function savedPlans(engine: OfflineHandle | null, account?: string): PlansRead | null {
  const reads = [storedPlans(engine), latest]
    .filter((read) => read !== null)
    .filter((read) => account === undefined || read.copy.account === account)
  // Another tab can have stored a newer copy.
  const newest = reads.sort((a, b) => b.savedAt - a.savedAt)[0]
  return newest ? { copy: newest.copy, savedAt: newest.savedAt, offline: !navigator.onLine } : null
}

let reading: Promise<unknown> = Promise.resolve()

/**
 * Asks the server for the plans that changed since this device's copy, and keeps them in it. Without
 * a network the answer is the copy. Reads run one after another, so one asked for after a change
 * always sees that change. Throws when the server refuses, or when there is no copy to fall back on.
 */
export function syncPlans(engine: OfflineHandle | null, account?: string): Promise<PlansRead> {
  const read = reading.then(() => readChanges(engine, account))
  reading = read.catch(() => undefined)
  return read
}

async function readChanges(engine: OfflineHandle | null, account?: string): Promise<PlansRead> {
  const store = engine?.available ? engine : null
  const saved = savedPlans(store, account)
  try {
    const response = await fetch(changesPath(saved?.copy ?? null, Date.now()), { cache: 'no-store', credentials: 'include' })
    if (response.status === 401) {
      latest = null
      throw new SignedOut('Sign in to read your plans.')
    }
    if (!response.ok) throw new Error('Could not read your plans.')
    const changes = (await response.json()) as PlanChanges
    const savedAt = Date.now()
    const copy = applyChanges(saved?.copy ?? null, changes, savedAt)
    latest = { copy, savedAt, offline: false }
    if (store) keepOnDevice(store, copy)
    return { copy, savedAt, offline: false }
  } catch (error) {
    // A server that answers with an error is not offline: the page keeps its rows and says so.
    if (!(error instanceof TypeError) && navigator.onLine) throw error
    store?.noteNetwork(false)
    if (!saved) throw error
    return { ...saved, offline: true }
  }
}

/** Best effort: a store that broke must not take an answer that arrived from the page. */
function keepOnDevice(store: OfflineHandle, copy: PlanCopy): void {
  try {
    store.rememberDashboard(PLANS_KEY, copy)
    store.noteNetwork(true)
    syncOwnedCatalog(store, copy)
    void warmOwnedPlans(store)
  } catch {
    // The page keeps `latest`.
  }
}

/** Keep the copy and the saved plan pages current from any page, not only from the lists. */
export async function syncOwnedPlans(engine: OfflineHandle | null): Promise<void> {
  if (!engine?.available || !warmingAllowed()) return
  // A list that is opening reads now. Wait for it, so both do not ask.
  await reading
  try {
    // Not `latest`: a sign-out in another tab empties the store, and this must not fill it again. The
    // server is asked instead, and it says who is signed in.
    const saved = storedPlans(engine)
    if (saved && !dashboardFetchDue(saved.savedAt, Date.now())) {
      syncOwnedCatalog(engine, saved.copy)
      await warmOwnedPlans(engine)
    } else await syncPlans(engine)
    await rememberFirstAccount(engine)
  } catch {
    // The next run tries again.
  }
}

export async function warmOwnedPlans(engine: OfflineHandle): Promise<void> {
  if (!engine.available || !warmingAllowed()) return
  // The worker caches plan pages only once it controls this page. Its controllerchange runs this again.
  const worker = typeof navigator !== 'undefined' && 'serviceWorker' in navigator
  if (!planPageCacheReady({ serviceWorker: worker, controller: Boolean(worker && navigator.serviceWorker.controller) })) return
  if (warming) {
    // A newer catalog arrived mid-run. Check again when this run ends.
    warmAgain = true
    return
  }
  const due = plansToWarm(warmPlans(engine.catalog()), engine.catalog(), Date.now(), undefined, SHELL_CACHE_NAME)
  if (due.length === 0) return
  warming = true
  try {
    let index = 0
    async function worker(): Promise<void> {
      for (;;) {
        const id = due[index]
        index += 1
        if (!id) return
        await whenIdle()
        if (!warmingAllowed()) return
        await warmOne(engine, id)
      }
    }
    await Promise.all([worker(), worker()])
  } finally {
    warming = false
    if (warmAgain) {
      warmAgain = false
      void warmOwnedPlans(engine)
    }
  }
}

/** The lists save the account when they load. A device that only opened plans has none yet, and needs it to open a list offline. */
async function rememberFirstAccount(engine: OfflineHandle): Promise<void> {
  if (engine.account()) return
  const response = await fetch('/api/account?plans=none', { cache: 'no-store', credentials: 'include' })
  if (response.ok) engine.rememberAccount(await response.json())
}

function syncOwnedCatalog(engine: OfflineHandle, { plans }: PlanCopy): void {
  engine.rememberCatalog(catalogFromOwned(plans.filter((plan) => plan.status === 'running'), plans, engine.catalog()))
}

function warmPlans(rows: readonly CatalogRow[]): WarmPlan[] {
  return rows.map((row) => ({
    id: row.id,
    versionKey: row.versionKey ?? '',
    recency: row.recency ?? 0,
  }))
}

async function warmOne(engine: OfflineHandle, id: string): Promise<void> {
  const row = engine.catalog().find((entry) => entry.id === id)
  const basePath = `/plans/${id}`
  try {
    const snapshotResponse = await fetch(`${basePath}/api/snapshot`, { cache: 'no-store', credentials: 'include' })
    if (!snapshotResponse.ok) {
      // A failing plan waits WARM_INTERVAL_MS instead of being fetched on every dashboard poll,
      // but it is not recorded as saved.
      engine.markWarmFailed(id, Date.now())
      return
    }
    engine.storePlanSnapshot(id, basePath, (await snapshotResponse.json()) as PlanSnapshot)
    const page = await fetch(basePath, { credentials: 'include', headers: { accept: 'text/html' } })
    await page.text()
    if (!page.ok || page.redirected) {
      engine.markWarmFailed(id, Date.now())
      return
    }
    engine.markWarmed(id, row?.versionKey ?? '', Date.now(), SHELL_CACHE_NAME)
  } catch {
    // Network failure: the next online refresh tries this plan again.
  }
}

function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    const idle = window.requestIdleCallback
    if (typeof idle === 'function') idle(() => resolve(), { timeout: 2000 })
    else window.setTimeout(resolve, 200)
  })
}
