import {
  catalogFromOwned,
  dashboardFetchDue,
  planPageCacheReady,
  plansToWarm,
  type CatalogRow,
  type PlanSnapshot,
  type WarmPlan,
} from '../../src/offlineSync.ts'
import { SHELL_CACHE_NAME } from '../../src/shellCache.ts'
import type { OfflineHandle } from './engine.ts'

const PERIODS = ['day', 'week', 'month'] as const

type RefreshResult =
  | { body: unknown; savedAt: number; offline: boolean }
  | { missing: true }

type AccountPlans = { plans?: Array<{ id?: unknown; title?: unknown; mode?: unknown }> }

type DashboardPlans = { plans?: Array<Record<string, unknown>> }

let warming = false
let warmAgain = false

export function warmingAllowed(): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (connection?.saveData) return false
  if (typeof window !== 'undefined' && window.isSecureContext === false) return false
  return true
}

/** The Worker runs in UTC, so the page says which time zone its days are in. */
function dashboardUrl(period: string): string {
  const { timeZone } = new Intl.DateTimeFormat().resolvedOptions()
  return `/api/account/dashboard?${new URLSearchParams({ period, ...(timeZone ? { tz: timeZone } : {}) })}`
}

export async function refreshDeviceDashboards(
  engine: OfflineHandle | null,
  options: { period: string; force?: boolean },
): Promise<RefreshResult> {
  if (!engine?.available) return fetchWithoutDevice(options.period)
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    engine.noteNetwork(false)
    return storedPeriod(engine, options.period)
  }
  try {
    await refreshAccount(engine, false)
    const savedAt = Date.now()
    const body = await fetchPeriod(engine, options.period, options.force === true)
    syncOwnedCatalog(engine)
    void warmOwnedPlans(engine)
    void refreshOtherPeriods(engine, options.period)
    engine.noteNetwork(true)
    return { body, savedAt, offline: false }
  } catch {
    engine.noteNetwork(false)
    return storedPeriod(engine, options.period)
  }
}

/** Pull the account's plans into the device store from any page, not only the dashboard. */
export async function syncOwnedPlans(engine: OfflineHandle | null): Promise<void> {
  if (!engine?.available || !warmingAllowed()) return
  try {
    await refreshAccount(engine, false)
    if (!engine.account()) return
    syncOwnedCatalog(engine)
    engine.noteNetwork(true)
    await warmOwnedPlans(engine)
  } catch {
    engine.noteNetwork(false)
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

async function refreshAccount(engine: OfflineHandle, force: boolean): Promise<void> {
  const current = engine.account()
  if (!force && current && !dashboardFetchDue(current.savedAt, Date.now())) return
  const response = await fetch('/api/account', { cache: 'no-store', credentials: 'include' })
  if (response.status === 401) return
  if (!response.ok) throw new Error('Request failed')
  engine.rememberAccount(await response.json())
}

async function fetchPeriod(engine: OfflineHandle, period: string, force: boolean): Promise<unknown> {
  const saved = engine.dashboard(period)
  if (!force && saved && !dashboardFetchDue(saved.savedAt, Date.now())) return saved.payload
  const response = await fetch(dashboardUrl(period), {
    cache: 'no-store',
    credentials: 'include',
  })
  if (!response.ok) throw new Error('Request failed')
  const body: unknown = await response.json()
  engine.rememberDashboard(period, body)
  return body
}

async function refreshOtherPeriods(engine: OfflineHandle, current: string): Promise<void> {
  for (const period of PERIODS) {
    if (period === current) continue
    try {
      await fetchPeriod(engine, period, false)
    } catch {
      // The visible period already rendered. The other tabs keep their last copy.
    }
  }
  syncOwnedCatalog(engine)
  void warmOwnedPlans(engine)
}

function syncOwnedCatalog(engine: OfflineHandle): void {
  const account = engine.account()?.payload as AccountPlans | undefined
  if (!account || !Array.isArray(account.plans)) return
  const plans = account.plans
  const dashboardPlans = PERIODS.flatMap((period) => {
    const body = engine.dashboard(period)?.payload as DashboardPlans | undefined
    return Array.isArray(body?.plans) ? body.plans : []
  })
  engine.rememberCatalog(catalogFromOwned(plans, dashboardPlans, engine.catalog()))
}

async function fetchWithoutDevice(period: string): Promise<RefreshResult> {
  try {
    const response = await fetch(dashboardUrl(period), {
      cache: 'no-store',
      credentials: 'include',
    })
    if (!response.ok) return { missing: true }
    return { body: await response.json(), savedAt: Date.now(), offline: false }
  } catch {
    return { missing: true }
  }
}

function storedPeriod(engine: OfflineHandle | null, period: string): RefreshResult {
  const saved = engine?.dashboard(period)
  if (!saved) return { missing: true }
  return { body: saved.payload, savedAt: saved.savedAt, offline: true }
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
