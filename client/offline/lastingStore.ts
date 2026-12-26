import type { OfflineHandle } from './engine.ts'

/** Opens the device store. Aborting `signal` closes it for good. `returning` is true when the page came back to life. */
export type OpenStore = (signal: AbortSignal, returning: boolean) => Promise<OfflineHandle>

type StorePage = Pick<Window, 'addEventListener' | 'removeEventListener'>

/** Leaving a page cancels its loads a moment before `pagehide`, so a failure this close to it is not final. */
const LEAVE_MS = 400

type Opening = { promise: Promise<OfflineHandle | null>; resolve: (store: OfflineHandle | null) => void; settled: boolean }

function newOpening(): Opening {
  let resolve: Opening['resolve'] = () => undefined
  const promise = new Promise<OfflineHandle | null>((done) => {
    resolve = done
  })
  const opening: Opening = {
    promise,
    settled: false,
    resolve: (store) => {
      opening.settled = true
      resolve(store)
    },
  }
  return opening
}

/**
 * One handle that outlives the device store behind it. Null when this browser cannot open a store.
 *
 * A page that goes into the back-forward cache loses its store: TanStack closes the database and
 * stops its worker on `pagehide`, and Safari takes the page's Web Locks. Neither comes back with the
 * page, so the first write failed the collections and every later one threw. Here the store is closed
 * when the page is left and a new one is opened when it returns. Reads show the last store until then.
 * Writes wait for the new one. The outbox is in IndexedDB, so the new store sends what still waits.
 */
export async function openLastingStore(
  open: OpenStore,
  sendDirect: OfflineHandle['submit'],
  page: StorePage = window,
): Promise<OfflineHandle | null> {
  const listeners = new Set<() => void>()
  let opening = newOpening()
  let current = new AbortController()
  let shown: OfflineHandle | null = null
  let usable = true

  async function start(returning: boolean): Promise<void> {
    const mine = new AbortController()
    current = mine
    const store = await open(mine.signal, returning).catch(() => null)
    if (!store && returning) await new Promise((resolve) => setTimeout(resolve, LEAVE_MS))
    // The page was left meanwhile. Coming back starts another one.
    if (mine.signal.aborted) return
    usable = Boolean(store)
    if (store) {
      shown = store
      store.subscribe(() => {
        if (!mine.signal.aborted) tell()
      })
    }
    opening.resolve(store)
    if (returning) tell()
  }

  function tell(): void {
    for (const listener of listeners) listener()
  }

  function left(event: Event): void {
    // A page that is not kept is gone, so there is nothing to open again.
    if (!(event as PageTransitionEvent).persisted || current.signal.aborted) return
    if (opening.settled) opening = newOpening()
    current.abort()
  }

  function returned(): void {
    if (current.signal.aborted) void start(true)
  }

  page.addEventListener('pagehide', left)
  page.addEventListener('pageshow', returned)
  void start(false)
  const first = await opening.promise
  if (!first) {
    page.removeEventListener('pagehide', left)
    page.removeEventListener('pageshow', returned)
    return null
  }

  const read = (): OfflineHandle => shown ?? first
  /** At once when the store is open, else as soon as it is. Dropped when it cannot be opened again. */
  function write(apply: (store: OfflineHandle) => void): void {
    if (opening.settled) {
      if (usable) apply(read())
      return
    }
    void opening.promise.then((store) => {
      if (store) apply(store)
    })
  }

  const handle: OfflineHandle = {
    get available() {
      return usable
    },
    get hydrated() {
      return read().hydrated
    },
    plan: (id) => read().plan(id),
    comments: (planId) => read().comments(planId),
    catalog: () => read().catalog(),
    account: () => read().account(),
    dashboard: (period) => read().dashboard(period),
    versions: (planId) => read().versions(planId),
    settings: (scope) => read().settings(scope),
    pendingCount: () => read().pendingCount(),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    noteLive: (event, data) => write((store) => store.noteLive(event, data)),
    rememberCatalog: (rows) => write((store) => store.rememberCatalog(rows)),
    rememberAccount: (payload) => write((store) => store.rememberAccount(payload)),
    rememberDashboard: (period, payload) => write((store) => store.rememberDashboard(period, payload)),
    storePlanSnapshot: (id, basePath, snapshot) => write((store) => store.storePlanSnapshot(id, basePath, snapshot)),
    rememberVersions: (planId, listed) => write((store) => store.rememberVersions(planId, listed)),
    rememberVersion: (row) => write((store) => store.rememberVersion(row)),
    markWarmed: (id, versionKey, warmedAt, cacheName) => write((store) => store.markWarmed(id, versionKey, warmedAt, cacheName)),
    markWarmFailed: (id, failedAt) => write((store) => store.markWarmFailed(id, failedAt)),
    noteNetwork: (online) => write((store) => store.noteNetwork(online)),
    submit: async (input) => {
      const store = await opening.promise
      return store ? store.submit(input) : sendDirect(input)
    },
    syncPlan: async () => (await opening.promise)?.syncPlan(),
    clearDevice: async (options) => ((await opening.promise) ?? read()).clearDevice(options),
    saveSettings: async (scope, patch) => ((await opening.promise) ?? read()).saveSettings(scope, patch),
  }
  return handle
}
