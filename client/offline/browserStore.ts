import { createCollection, type Collection } from '@tanstack/db'
import {
  BrowserCollectionCoordinator,
  createBrowserWASQLitePersistence,
  openBrowserWASQLiteOPFSDatabase,
  persistedCollectionOptions,
} from '@tanstack/browser-db-sqlite-persistence'
import { NonRetriableError, startOfflineExecutor, type OfflineExecutor } from '@tanstack/offline-transactions'
import {
  applyLiveToPlan,
  commentPartReady,
  commentRowsFromSnapshot,
  planRowFromSnapshot,
  plansToEvict,
  settingsWinner,
  settingsRowFrom,
  accountWithSettings,
  type AccountRow,
  type CatalogRow,
  type CommentRow,
  type DashboardStoreRow,
  type PlanRow,
  type PlanSnapshot,
  type SettingsRow,
  type UserMutationKind,
  type VersionRow,
  versionRowId,
  versionRowsFromList,
} from '../../src/offlineSync.ts'
import { paintOfflineStatus, planContext, type OfflineHandle, type PlanPostResult } from './engine.ts'
import { forgetCachedDocuments } from './forgetDocuments.ts'
import { createOutboxLeader } from './outboxLeader.ts'
import { viewingPlanVersion } from '../versionView.ts'
import { applyAppearance } from '../../src/appearanceDom.ts'

type SyncWrite = {
  begin: (options?: { snapshot?: boolean }) => void
  write: (message: { type: 'insert' | 'update'; value: object } | { type: 'delete'; key: string }) => void
  commit: () => unknown
  markReady: () => void
  fail: (error: unknown) => void
  reportError: (error: unknown) => void
  reportHealthy: () => void
}

// New collections are new ids at this same version. Bumping it resets every
// collection (TanStack's default mismatch policy) and would drop plan rows the
// outbox still points at. The outbox itself lives in IndexedDB, not this file.
const SCHEMA = 1

/**
 * One write to a device collection. `put` and `drop` touch only the rows they name, so two writes
 * close together cannot erase each other. A write only shows in `toArray` once the one before it
 * has been saved, so a full snapshot built from `toArray` could drop a row that was still saving.
 * `replace` is a full snapshot and is kept for clearing the device.
 */
type RowChange<T> = { put?: readonly T[]; drop?: readonly string[]; replace?: readonly T[] }

/** Returns once the write is saved and readable, or at once when it is not waited on. */
type RowWriter<T> = ((change: RowChange<T>) => unknown) | null

type QueuedMutation = {
  kind: UserMutationKind
  path: string
  body: unknown
  basePath: string
  planId: string
  /** Plan revision when the person acted. Missing on writes queued before this field existed. */
  baseRevision?: number
}

/** Signing out waits this long at most for the store to be empty. */
const CLEAR_MS = 3000

const NOT_KEPT = 'Could not send this change, and it is not saved on this device. Try again.'

/**
 * Opens the device store of this page. Aborting `signal` closes it: it stops sending, writing and
 * painting, and leaves the outbox to the next store. `returning` is for a page that came back.
 */
export async function openBrowserStore(signal: AbortSignal, returning = false): Promise<OfflineHandle> {
  const database = await openBrowserWASQLiteOPFSDatabase({ databaseName: 'living-plan.sqlite', signal })
  signal.throwIfAborted()
  const coordinator = new BrowserCollectionCoordinator({ dbName: 'living-plan' })
  const persistence = createBrowserWASQLitePersistence({ database, coordinator })
  const listeners = new Set<() => void>()
  let failed = 0
  let reachable = navigator.onLine
  const results = new Map<string, unknown>()
  /** Writes made while another tab sends the outbox. They go out at once and are not kept for later. */
  const unkept = new Set<string>()
  const writers: {
    plans: RowWriter<PlanRow>
    comments: RowWriter<CommentRow>
    catalog: RowWriter<CatalogRow>
    settings: RowWriter<SettingsRow>
    account: RowWriter<AccountRow>
    dashboards: RowWriter<DashboardStoreRow>
    versions: RowWriter<VersionRow>
  } = { plans: null, comments: null, catalog: null, settings: null, account: null, dashboards: null, versions: null }

  /**
   * `full` makes a put replace the whole row. `partial` merges it into the stored row when it is
   * applied, so a put can leave out a field another write owns.
   */
  function syncOptions<T extends object>(
    id: string,
    assign: (apply: (change: RowChange<T>) => unknown) => void,
    rowUpdateMode: 'full' | 'partial' = 'full',
  ) {
    return {
      id,
      getKey: (row: T & { id: string }) => row.id,
      persistence,
      schemaVersion: SCHEMA,
      initialRender: { strategy: 'network-first' as const, networkTimeoutMs: 0 },
      sync: {
        rowUpdateMode,
        sync: (params: SyncWrite) => {
          assign((change) => {
            if (change.replace) {
              params.begin({ snapshot: true })
              for (const row of change.replace) params.write({ type: 'insert', value: row })
            } else {
              params.begin()
            }
            // An update writes the row whether or not it is stored yet.
            for (const row of change.put ?? []) params.write({ type: 'update', value: row })
            for (const key of change.drop ?? []) params.write({ type: 'delete', key })
            // Settles once the write is saved and shows in the collection.
            return params.commit()
          })
          params.markReady()
        },
      },
    }
  }

  const plans = createCollection(persistedCollectionOptions<PlanRow, string>(syncOptions<PlanRow>('plans', (apply) => { writers.plans = apply })))
  const comments = createCollection(persistedCollectionOptions<CommentRow, string>(syncOptions<CommentRow>('comments', (apply) => { writers.comments = apply })))
  const catalog = createCollection(persistedCollectionOptions<CatalogRow, string>(syncOptions<CatalogRow>('catalog', (apply) => { writers.catalog = apply }, 'partial')))
  const settings = createCollection(persistedCollectionOptions<SettingsRow, string>(syncOptions<SettingsRow>('settings', (apply) => { writers.settings = apply })))
  const account = createCollection(persistedCollectionOptions<AccountRow, string>(syncOptions<AccountRow>('account', (apply) => { writers.account = apply })))
  const dashboards = createCollection(persistedCollectionOptions<DashboardStoreRow, string>(syncOptions<DashboardStoreRow>('dashboards', (apply) => { writers.dashboards = apply })))
  const versions = createCollection(persistedCollectionOptions<VersionRow, string>(syncOptions<VersionRow>('versions', (apply) => { writers.versions = apply })))

  const executor: OfflineExecutor = startOfflineExecutor({
    collections: { plans, comments, catalog, settings, account, dashboards, versions },
    mutationFns: {
      submit: async ({ transaction, idempotencyKey }) => {
        const meta = transaction.metadata as QueuedMutation
        const result = await sendMutation(meta, idempotencyKey, !unkept.has(idempotencyKey)).finally(async () => {
          // The next store sends this row. Settling it here too would change the outbox under that store.
          if (signal.aborted && !unkept.has(idempotencyKey)) await new Promise<never>(() => undefined)
        })
        results.set(idempotencyKey, result)
        return result
      },
    },
    shouldRetry: (error) => (error instanceof NonRetriableError ? false : undefined),
    // Without Web Locks, TanStack picks its own fallback.
    ...(navigator.locks ? { leaderElection: createOutboxLeader(navigator.locks, window, returning) } : {}),
  })

  signal.addEventListener('abort', () => {
    executor.dispose()
    coordinator.dispose()
    // The database closes itself on `pagehide`, which can cut this short.
    void Promise.resolve(database.close?.()).catch(() => undefined)
  })

  function notify(): void {
    if (signal.aborted) return
    paintOfflineStatus(handle, executor.getPendingCount(), failed, !reachable)
    for (const listener of listeners) listener()
  }

  async function sendMutation(meta: QueuedMutation, idempotencyKey: string, kept: boolean): Promise<unknown> {
    const plan = latestPlan(meta.planId)
    if (meta.kind === 'comment') {
      const partId = String((meta.body as { partId?: unknown } | null)?.partId ?? '')
      if (plan && !commentPartReady(plan.source, partId)) throw new NonRetriableError('The plan part is gone')
    }
    // The revision the person saw when they acted, so an agent edit made while offline is a conflict.
    const baseRevision = meta.baseRevision ?? plan?.revision ?? 0
    const body = { ...(meta.body && typeof meta.body === 'object' ? (meta.body as Record<string, unknown>) : {}), baseRevision }
    for (;;) {
      let response: Response
      try {
        response = await fetch(meta.path, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'idempotency-key': idempotencyKey },
          body: JSON.stringify(body),
        })
      } catch (error) {
        reachable = false
        notify()
        throw error
      }
      if (response.status === 401) {
        reachable = true
        if (!kept) throw new NonRetriableError('Sign in again, then send this change once more.')
        await waitUntilAuthed(meta.basePath, signal)
        signal.throwIfAborted()
        continue
      }
      if (response.status === 409) {
        reachable = true
        void refreshPlan()
        throw new NonRetriableError((await response.text()) || 'Rejected')
      }
      // Sent again, a refused write would hold up every later write to the same plan.
      if (refusedForGood(response.status)) {
        reachable = true
        throw new NonRetriableError((await response.text()) || `Request failed: ${response.status}`)
      }
      if (!response.ok) throw new Error(`Request failed: ${response.status}`)
      reachable = true
      const payload = await response.json().catch(() => ({}))
      void refreshPlan()
      return payload
    }
  }

  /** Resolves once the outbox holds the write. Never resolves for a write that settled first. */
  async function waitUntilStored(idempotencyKey: string, settled: () => boolean): Promise<void> {
    while (!settled()) {
      const rows = await executor.peekOutbox().catch(() => [])
      if (rows.some((row) => row.idempotencyKey === idempotencyKey)) return
      await wait(20)
      // The next store owns the outbox now, and may have sent and removed the row already.
      if (signal.aborted && !settled()) return
    }
    await new Promise<never>(() => undefined)
  }

  /** Send one write without the outbox. It is not kept for later if it fails. */
  async function sendNow(meta: QueuedMutation, idempotencyKey: string): Promise<PlanPostResult> {
    try {
      const body = await sendMutation(meta, idempotencyKey, false)
      notify()
      return { ok: true, status: 200, body, text: '' }
    } catch (error) {
      const refused = error instanceof NonRetriableError
      return { ok: false, status: refused ? 409 : 0, body: null, text: refused ? error.message : NOT_KEPT }
    }
  }

  /** One entry per refresh that waits for the host: the comments the live stream brought meanwhile. */
  const liveDuringRefresh = new Set<LiveComments>()

  async function refreshPlan(): Promise<void> {
    if (!document.getElementById('living-plan-mdx') && !document.getElementById('plan-mdx-root')) return
    // A version page embeds an old source. It is stored as a version, never as the live plan row.
    if (viewingPlanVersion() !== null) return
    const context = planContext()
    const arrived: LiveComments = new Map()
    liveDuringRefresh.add(arrived)
    try {
      const response = await fetch(`${context.basePath}/api/snapshot`, { cache: 'no-store' })
      if (response.status === 401) {
        await waitUntilAuthed(context.basePath, signal)
        return
      }
      if (!response.ok) return
      reachable = true
      const snapshot = (await response.json()) as PlanSnapshot
      publishSnapshot(context, { ...snapshot, comments: withLiveComments(snapshot.comments, arrived) })
    } catch {
      reachable = false
      notify()
    } finally {
      liveDuringRefresh.delete(arrived)
    }
  }

  /**
   * Plan rows this page wrote that the collection may not show yet. A put is readable only once the
   * one before it is saved, so a read-modify-write close behind another started from the older row
   * and put it back: a mode event right after an agent edit restored the old revision and source.
   * Reads that change a row use `latestPlan`. An entry goes once its write shows in the collection.
   */
  const writtenPlans = new Map<string, { row: PlanRow; seq: number }>()
  let planSeq = 0

  function latestPlan(id: string): PlanRow | undefined {
    return writtenPlans.get(id)?.row ?? plans.get(id)
  }

  function writePlans(change: RowChange<PlanRow>): Promise<void> {
    const writer = writers.plans
    if (!writer) return Promise.resolve()
    if (change.replace) writtenPlans.clear()
    for (const id of change.drop ?? []) writtenPlans.delete(id)
    const seq = (planSeq += 1)
    const put = change.put ?? []
    for (const row of put) writtenPlans.set(row.id, { row, seq })
    return Promise.resolve(writer(change))
      .catch(() => undefined)
      .then(() => {
        for (const row of put) if (writtenPlans.get(row.id)?.seq === seq) writtenPlans.delete(row.id)
      })
  }

  /** The same for comments: without it a reply that just arrived leaves the page until it is saved. */
  const writtenComments = new Map<string, { row: CommentRow; seq: number }>()
  let commentSeq = 0

  function latestComments(): CommentRow[] {
    const rows = new Map([...comments.toArray].map((row) => [row.id, row]))
    // A change the person made and the host has not confirmed wins, as it does in the collection.
    for (const [id, { row }] of writtenComments) if (!comments._state.optimisticUpserts.has(id)) rows.set(id, row)
    return [...rows.values()]
  }

  function writeComments(change: RowChange<CommentRow>): Promise<void> {
    const writer = writers.comments
    if (!writer) return Promise.resolve()
    if (change.replace) writtenComments.clear()
    for (const id of change.drop ?? []) writtenComments.delete(id)
    const seq = (commentSeq += 1)
    const put = change.put ?? []
    for (const row of put) writtenComments.set(row.id, { row, seq })
    return Promise.resolve(writer(change))
      .catch(() => undefined)
      .then(() => {
        for (const row of put) if (writtenComments.get(row.id)?.seq === seq) writtenComments.delete(row.id)
      })
  }

  function publishSnapshot(context: ReturnType<typeof planContext>, snapshot: PlanSnapshot): void {
    void writePlans(planChangeFromSnapshot(context, snapshot))
  }

  function planChangeFromSnapshot(context: ReturnType<typeof planContext>, snapshot: PlanSnapshot): RowChange<PlanRow> {
    const now = Date.now()
    const previous = latestPlan(context.id)
    const row = planRowFromSnapshot(context.id, context.host, context.basePath, snapshot, previous, now)
    const keptPlans = [...plans.toArray].filter((entry) => entry.id !== row.id)
    const nextPlans = [...keptPlans, row]
    const ownedIds = [...catalog.toArray].map((entry) => entry.id)
    const drop = new Set(plansToEvict(nextPlans, openPlanId(), 4, ownedIds))
    if (drop.size > 0) forgetCachedDocuments([...drop].map((id) => `/plans/${id}`))
    const stored = latestComments()
    const pending = stored.filter((entry) => entry.pending)
    const nextComments = commentRowsFromSnapshot(context.id, snapshot.comments, pending).filter((entry) => !drop.has(entry.planId))
    const nextIds = new Set(nextComments.map((entry) => entry.id))
    const staleComments = stored
      .filter((entry) => entry.planId === context.id || drop.has(entry.planId) || entry.pending)
      .filter((entry) => !nextIds.has(entry.id))
      .map((entry) => entry.id)
    void writeComments({ put: nextComments, drop: staleComments })
    notify()
    return { put: drop.has(row.id) ? [] : [row], drop: [...drop] }
  }

  function seedFromDocument(): void {
    if (viewingPlanVersion() !== null) return
    const context = planContext()
    if (latestPlan(context.id)) return
    const node = document.getElementById('living-plan-mdx')
    if (!node?.textContent) return
    try {
      const parsed = JSON.parse(node.textContent) as Partial<PlanSnapshot>
      const commentsNode = document.getElementById('living-plan-comments')
      const embedded = commentsNode?.textContent ? (JSON.parse(commentsNode.textContent) as unknown[]) : []
      publishSnapshot(context, {
        revision: typeof parsed.revision === 'number' ? parsed.revision : 0,
        source: typeof parsed.source === 'string' ? parsed.source : '',
        title: typeof parsed.title === 'string' ? parsed.title : '',
        mode: document.body.dataset.planMode || 'watch',
        responses: parsed.responses && typeof parsed.responses === 'object' ? parsed.responses : {},
        comments: Array.isArray(embedded) ? embedded : [],
        review: null,
        locked: Boolean(parsed.locked),
      })
    } catch {
      // The embedded script is only a seed. A bad parse leaves the database empty.
    }
  }

  async function loadCatalog(): Promise<void> {
    const { syncOwnedPlans } = await import('./warmPlans.ts')
    await syncOwnedPlans(handle)
  }

  async function loadSettings(): Promise<void> {
    const context = planContext()
    const onPlan = Boolean(document.getElementById('living-plan-mdx') || document.getElementById('plan-mdx-root'))
    try {
      if (onPlan && context.host === 'cloud') {
        // A hosted plan uses the owner's account appearance. A viewer of someone else's plan keeps the look the page was rendered with.
        if (document.body.dataset.planOwner !== 'true') return
        const response = await fetch('/api/account/settings', { cache: 'no-store', credentials: 'include' })
        if (!response.ok) return
        const payload = (await response.json()) as { settings?: Partial<SettingsRow> }
        const row = settingsRowFrom('account', payload.settings)
        const winner = settingsWinner(settings.get(row.id) ?? row, row)
        writeSettings(winner)
        patchStoredAccount(winner)
        // A page served from the device cache can be older than the account settings.
        applyAppearance(winner, { notify: true })
      } else if (onPlan) {
        // The local service keeps a theme per plan.
        const response = await fetch(`${context.basePath}/api/theme`, { cache: 'no-store' })
        if (!response.ok) return
        const theme = (await response.json()) as Partial<SettingsRow>
        const row = settingsRowFrom(`local:${context.id}`, theme)
        writers.settings?.({ put: [settingsWinner(settings.get(row.id) ?? row, row)] })
      } else if (!onPlan && (location.pathname.startsWith('/settings') || location.pathname.startsWith('/account'))) {
        const response = await fetch('/api/account?plans=none', { cache: 'no-store' })
        if (!response.ok) return
        const payload = (await response.json()) as { settings?: Partial<SettingsRow> }
        const local = settings.get('account')
        handle.rememberAccount(accountWithSettings(payload, local?.pending ? local : undefined))
        const row = settingsRowFrom('account', payload.settings)
        writers.settings?.({ put: [settingsWinner(settings.get(row.id) ?? row, row)] })
      }
      reachable = true
    } catch {
      reachable = false
    }
  }

  const handle: OfflineHandle = {
    available: true,
    hydrated: false,
    plan: (id) => plans.get(id),
    comments: (planId) => latestComments().filter((row) => row.planId === planId),
    catalog: () => [...catalog.toArray],
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    syncPlan: () => refreshPlan(),
    noteLive: (event, data) => {
      const context = planContext()
      if (event === 'comment' && data && typeof data === 'object') {
        const { id } = data as { id?: unknown }
        if (typeof id === 'string' && id) for (const arrived of liveDuringRefresh) arrived.set(id, data)
      }
      const current = latestPlan(context.id)
      if (!current) return
      void writePlans({ put: [applyLiveToPlan(current, event, data)] })
      if (event === 'comment' && data && typeof data === 'object') {
        const comment = data as Record<string, unknown>
        const id = typeof comment.id === 'string' ? comment.id : ''
        if (!id) return
        void writeComments({
          put: [{ id, planId: context.id, partId: typeof comment.partId === 'string' ? comment.partId : '', pending: false, comment }],
        })
      }
    },
    submit: async ({ kind, path, body }) => {
      const context = planContext()
      const idempotencyKey = crypto.randomUUID()
      const metadata: QueuedMutation = {
        kind,
        path,
        body,
        basePath: context.basePath,
        planId: context.id,
        baseRevision: latestPlan(context.id)?.revision,
      }
      const write = optimisticWrite(plans, comments, context.id, kind, body, idempotencyKey, path)
      // Nothing on this device to change, so the outbox would drop it unsent. Send it now instead.
      if (!write) return sendNow(metadata, idempotencyKey)
      // Until it has started, the executor counts as not leading and would not keep the write.
      if (!executor.isOfflineEnabled) await Promise.race([executor.waitForInit().catch(() => undefined), wait(2500)])
      const kept = executor.isOfflineEnabled
      if (!kept) unkept.add(idempotencyKey)
      // autoCommit stays off: mutate() would commit, and the commit() below would then throw.
      const transaction = executor.createOfflineTransaction({
        mutationFnName: 'submit',
        autoCommit: false,
        idempotencyKey,
        metadata,
      })
      try {
        transaction.mutate(write)
      } catch {
        // The device copy cannot take the change, for example after its database failed.
        return sendNow(metadata, idempotencyKey)
      }
      let done = false
      const settled = transaction
        .commit()
        .then(() => ({ ok: true as const, status: 200, body: results.get(idempotencyKey) ?? null, text: '' }))
        .catch((error: unknown) => {
          failed += 1
          notify()
          const message = error instanceof NonRetriableError ? error.message : NOT_KEPT
          return { ok: false as const, status: 409, body: null, text: message }
        })
        .finally(() => {
          done = true
          unkept.delete(idempotencyKey)
        })
      const offline = !navigator.onLine
      if (offline) {
        reachable = false
        notify()
      }
      // Another tab leads, so only the answer tells whether this change went out.
      if (!kept) return settled
      // Queued means the outbox holds it. Online, look only once the answer is late: reading the
      // outbox right away would hold up the write that has to land there before it is sent.
      const stored = (offline ? Promise.resolve() : wait(2500)).then(() => waitUntilStored(idempotencyKey, () => done))
      return Promise.race([
        settled,
        stored.then(() => ({
          ok: true as const,
          status: 202,
          body: optimisticBody(kind, body, idempotencyKey),
          text: '',
          queued: true,
        })),
      ])
    },
    rememberCatalog: (rows) => {
      const previous = [...catalog.toArray].map((row) => row.id)
      const nextIds = new Set(rows.map((row) => row.id))
      const released = previous.filter((id) => !nextIds.has(id))
      // Warm fields are left out so this merge keeps what markWarmed and markWarmFailed wrote, even mid-save.
      writers.catalog?.({
        put: rows.map(({ warmedAt: _warmedAt, failedAt: _failedAt, cacheName: _cacheName, ...row }) => row as CatalogRow),
        drop: released,
      })
      const drop = new Set(plansToEvict([...plans.toArray], openPlanId(), 4, rows.map((row) => row.id), released))
      // Versions are kept for owned plans only.
      const releasedSet = new Set(released)
      const staleVersions = [...versions.toArray].filter((row) => releasedSet.has(row.planId)).map((row) => row.id)
      if (staleVersions.length > 0) writers.versions?.({ drop: staleVersions })
      if (drop.size > 0) {
        void writePlans({ drop: [...drop] })
        void writeComments({ drop: latestComments().filter((row) => drop.has(row.planId)).map((row) => row.id) })
        forgetCachedDocuments([...drop].map((id) => `/plans/${id}`))
      }
      notify()
    },
    account: () => account.get('me') ?? null,
    rememberAccount: (payload) => {
      writers.account?.({ put: [{ id: 'me', payload, savedAt: Date.now() }] })
      notify()
    },
    dashboard: (period) => dashboards.get(period) ?? null,
    rememberDashboard: (period, payload) => {
      writers.dashboards?.({ put: [{ id: period, payload, savedAt: Date.now() }] })
      notify()
    },
    storePlanSnapshot: (id, basePath, snapshot) => {
      publishSnapshot({ id, host: basePath.startsWith('/plans/') ? 'cloud' : 'local', basePath }, snapshot)
    },
    versions: (planId) =>
      [...versions.toArray].filter((row) => row.planId === planId).sort((left, right) => right.seq - left.seq),
    rememberVersions: (planId, listed) => {
      const change = versionRowsFromList(planId, listed, [...versions.toArray])
      writers.versions?.(change)
      notify()
    },
    rememberVersion: (row) => {
      writers.versions?.({ put: [{ ...row, id: versionRowId(row.planId, row.seq) }] })
      notify()
    },
    markWarmed: (id, versionKey, warmedAt, cacheName) => {
      // Catalog puts merge, so this changes only these fields of a row that is still listed.
      if (!catalog.get(id)) return
      writers.catalog?.({ put: [{ id, versionKey, warmedAt, cacheName } as CatalogRow] })
    },
    markWarmFailed: (id, failedAt) => {
      if (!catalog.get(id)) return
      writers.catalog?.({ put: [{ id, failedAt } as CatalogRow] })
    },
    pendingCount: () => executor.getPendingCount(),
    noteNetwork: (online) => {
      reachable = online
      notify()
    },
    clearDevice: async (options) => {
      const pending = executor.getPendingCount()
      if (pending > 0 && !options?.force) {
        const noun = pending === 1 ? '1 change has' : `${pending} changes have`
        if (!window.confirm(`${noun} not been sent. Sign out anyway?`)) return false
      }
      if (executor.getPendingCount() > 0) await executor.clearOutbox()
      const { catalog, settings, account, dashboards, versions } = writers
      const emptied = [writePlans, writeComments, catalog, settings, account, dashboards, versions].map(async (write) => {
        await write?.({ replace: [] })
      })
      // An answer that was on its way must not fill the store again while the page waits to leave.
      for (const name of Object.keys(writers) as (keyof typeof writers)[]) writers[name] = null
      forgetCachedDocuments()
      // The page closes the database as it leaves, and a write that is not saved by then is lost.
      await Promise.race([Promise.allSettled(emptied), wait(CLEAR_MS)])
      notify()
      return true
    },
    settings: (scope) => settings.get(scope),
    saveSettings: async (scope, patch) => {
      const current = settings.get(scope)
      const next: SettingsRow = {
        id: scope,
        accent: patch.accent ?? current?.accent ?? '#0f766e',
        pageWidth: patch.pageWidth ?? current?.pageWidth ?? 'default',
        diffsTheme: patch.diffsTheme ?? current?.diffsTheme ?? 'pierre',
        wrapCode: patch.wrapCode ?? current?.wrapCode ?? false,
        updatedAt: Math.max(Date.now(), (current?.updatedAt ?? 0) + 1),
        pending: true,
        url: patch.url,
      }
      writeSettings(next)
      if (scope === 'account') patchStoredAccount(next)
      await pushSettings(next)
    },
  }

  function writeSettings(row: SettingsRow): void {
    writers.settings?.({ put: [row] })
  }

  /** Keep the stored account in step, so the settings page and dashboard read the change offline. */
  function patchStoredAccount(row: SettingsRow): void {
    const stored = account.get('me')
    if (!stored) return
    writers.account?.({ put: [{ ...stored, payload: accountWithSettings(stored.payload, row) }] })
  }

  /** Send one settings row. It stays pending on a network failure and is sent again when the network returns. */
  async function pushSettings(row: SettingsRow): Promise<void> {
    if (!row.url) return
    try {
      const response = await fetch(row.url, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          accent: row.accent,
          pageWidth: row.pageWidth,
          diffsTheme: row.diffsTheme,
          wrapCode: row.wrapCode,
          updatedAt: row.updatedAt,
        }),
      })
      reachable = true
      const latest = settings.get(row.id)
      // A rejected change (signed out, bad value) is dropped. Only a newer edit keeps the pending flag.
      if (latest && latest.updatedAt === row.updatedAt) writeSettings({ ...latest, pending: false })
      if (!response.ok) window.showPlanToast?.('Could not save those settings.', 'error')
    } catch {
      reachable = false
    }
    notify()
  }

  async function flushSettings(): Promise<void> {
    if (!navigator.onLine) return
    for (const row of [...settings.toArray]) {
      if (row.pending) await pushSettings(row)
    }
  }

  await Promise.all([plans.preload(), comments.preload(), catalog.preload(), settings.preload(), account.preload(), dashboards.preload(), versions.preload()].map((job) => job.catch(() => undefined)))
  signal.throwIfAborted()
  // Before 2.56 each period and the Progress page had a copy of their own.
  const older = ['day', 'week', 'month', 'progress'].filter((id) => dashboards.has(id))
  if (older.length > 0) writers.dashboards?.({ put: [], drop: older })
  handle.hydrated = true
  // A page that came back can be from before a log out. The host answers whether the plan is still theirs.
  if (!returning) seedFromDocument()
  void refreshPlan()
  void loadCatalog()
  void flushSettings().then(() => loadSettings())
  window.addEventListener('offline', () => {
    reachable = false
    notify()
  }, { signal })
  window.addEventListener('online', () => {
    reachable = true
    void refreshPlan()
    void flushSettings()
    void loadCatalog()
    notify()
  }, { signal })
  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    void loadCatalog()
  }, { signal })
  const refresh = window.setInterval(() => {
    if (navigator.onLine && document.visibilityState !== 'hidden') void loadCatalog()
  }, 60_000)
  signal.addEventListener('abort', () => window.clearInterval(refresh))
  comments.subscribeChanges(() => notify())
  versions.subscribeChanges(() => notify())
  plans.subscribeChanges(() => notify())
  notify()
  return handle
}

export type LiveComments = Map<string, unknown>

/**
 * The comments of a snapshot, with those the live stream brought while it was on its way. The host
 * can have made the snapshot before them, and it would take a reply that just arrived off the page.
 */
export function withLiveComments(comments: unknown[], arrived: LiveComments): unknown[] {
  if (arrived.size === 0) return comments
  const idOf = (comment: unknown) => (comment as { id?: string } | null)?.id ?? ''
  const known = new Set(comments.map(idOf))
  const added = [...arrived].filter(([id]) => !known.has(id)).map(([, comment]) => comment)
  return [...comments.map((comment) => arrived.get(idOf(comment)) ?? comment), ...added]
}

/**
 * The device copy of one user write, applied while it waits in the outbox. Null when there is no
 * row on this device for it to change. A TanStack transaction with no row change settles without
 * calling its send function, so the caller sends that write straight away instead.
 */
export function optimisticWrite(
  plans: Pick<Collection<PlanRow, string>, 'get' | 'update'>,
  comments: Pick<Collection<CommentRow, string>, 'get' | 'insert' | 'update'>,
  planId: string,
  kind: UserMutationKind,
  body: unknown,
  idempotencyKey: string,
  path = '',
): (() => void) | null {
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  if (kind === 'comment') {
    const id = `pending:${idempotencyKey}`
    return () => {
      comments.insert({
        id,
        planId,
        partId: String(record.partId ?? ''),
        pending: true,
        comment: {
          id,
          partId: String(record.partId ?? ''),
          kind: String(record.kind ?? 'part'),
          text: String(record.text ?? ''),
          excerpt: String(record.excerpt ?? ''),
          createdAt: Date.now(),
          addressingAt: null,
          addressedAt: null,
        },
      })
    }
  }
  const plan = plans.get(planId)
  if (kind === 'mode' && plan && (record.mode === 'watch' || record.mode === 'comment' || record.mode === 'review')) {
    return () =>
      plans.update([planId], (drafts) => {
        const draft = drafts[0]
        if (draft) draft.mode = record.mode as PlanRow['mode']
      })
  }
  if (kind === 'interaction' && plan && typeof record.id === 'string') {
    return () =>
      plans.update([planId], (drafts) => {
        const draft = drafts[0]
        if (draft) draft.responses = { ...draft.responses, [record.id as string]: record }
      })
  }
  const decision = record.decision
  if (kind === 'review' && plan && (decision === 'approve' || decision === 'deny' || decision === 'iterate')) {
    return () =>
      plans.update([planId], (drafts) => {
        const draft = drafts[0]
        if (!draft) return
        draft.review = { decision, ...(typeof record.note === 'string' && record.note ? { note: record.note } : {}) }
        // Approve and deny return the plan to watch, as the host does.
        if (decision !== 'iterate') draft.mode = 'watch'
      })
  }
  const commentId = kind === 'address' ? addressedCommentId(path) : ''
  const stored = commentId ? comments.get(commentId) : undefined
  if (stored && stored.planId === planId) {
    return () =>
      comments.update([commentId], (drafts) => {
        const draft = drafts[0]
        if (draft) draft.comment = { ...draft.comment, addressedAt: Date.now(), addressingAt: null }
      })
  }
  return null
}

/** The comment id in `.../api/comments/<id>/address`. */
function addressedCommentId(path: string): string {
  const match = path.match(/\/api\/comments\/([^/?#]+)\/address(?:[?#]|$)/)
  if (!match?.[1]) return ''
  try {
    return decodeURIComponent(match[1])
  } catch {
    return ''
  }
}

/** A refusal the host will repeat on every attempt. A timeout or a rate limit is worth trying again. */
export function refusedForGood(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429
}

function optimisticBody(kind: UserMutationKind, body: unknown, idempotencyKey: string): unknown {
  if (kind !== 'comment' && kind !== 'reply') return { ok: true }
  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
  return {
    ok: true,
    comment: {
      id: `pending:${idempotencyKey}`,
      partId: String(record.partId ?? ''),
      kind: String(record.kind ?? 'part'),
      text: String(record.text ?? ''),
      excerpt: String(record.excerpt ?? ''),
      createdAt: Date.now(),
      addressingAt: null,
      addressedAt: null,
    },
  }
}

function openPlanId(): string {
  const match = location.pathname.match(/^\/plans\/([A-Za-z0-9_-]{8,80})$/)
  return match?.[1] ?? ''
}

function emptySettings(id: string): SettingsRow {
  return { id, accent: '#0f766e', pageWidth: 'default', diffsTheme: 'pierre', wrapCode: false, updatedAt: 0 }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function waitUntilAuthed(basePath: string, signal: AbortSignal): Promise<void> {
  while (!signal.aborted) {
    if (!navigator.onLine) {
      await new Promise<void>((resolve) => window.addEventListener('online', () => resolve(), { once: true }))
    }
    try {
      const response = await fetch(`${basePath}/api/snapshot`, { cache: 'no-store' })
      if (response.status !== 401) return
    } catch {
      // Stay on this outbox row until the host answers.
    }
    await wait(2000)
  }
}
