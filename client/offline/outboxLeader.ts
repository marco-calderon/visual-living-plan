import type { LeaderElection } from '@tanstack/offline-transactions'

/** The name TanStack's own leader uses, so a tab still on an older version is counted too. */
export const OUTBOX_LOCK = 'offline-executor-leader'

type OutboxPage = Pick<Window, 'addEventListener' | 'removeEventListener'> & {
  document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>
}

/**
 * Elects the one tab that sends the outbox, with a Web Lock held for as long as the page lives.
 *
 * Safari takes a page's locks away when the page goes into the back-forward cache. The lock request
 * then rejects with an AbortError, and that arrives only once the page is back, after `pageshow`.
 * TanStack's `WebLocksLeader` does not handle that request, so coming back was an unhandled
 * DOMException, and the page still counted itself as leader without the lock. Here a lost lock ends
 * the leadership and the page queues for it again, behind any tab that took it meanwhile.
 *
 * `queueWhenTaken` is for a page that came back: its store is new, and it takes its turn after a tab
 * that leads now.
 */
export function createOutboxLeader(
  locks: Pick<LockManager, 'request'>,
  page: OutboxPage,
  queueWhenTaken = false,
): LeaderElection & { dispose: () => void } {
  const listeners = new Set<(isLeader: boolean) => void>()
  let leader = false
  /** The request that holds the lock or waits for it. Aborting it gives up either. */
  let current: AbortController | null = null
  let release: (() => void) | null = null

  function setLeader(next: boolean): void {
    if (leader === next) return
    leader = next
    for (const listener of listeners) listener(next)
  }

  /** Resolves with whether this page leads. A page that queues waits for its turn, however long that takes. */
  function request(queue: boolean): Promise<boolean> {
    const mine = new AbortController()
    current = mine
    return new Promise<boolean>((resolve) => {
      // The Web Locks API does not allow a signal together with `ifAvailable`.
      const options: LockOptions = queue ? { mode: 'exclusive', signal: mine.signal } : { mode: 'exclusive', ifAvailable: true }
      locks
        .request(OUTBOX_LOCK, options, (lock) => {
          if (!lock || current !== mine) {
            const taken = current === mine
            if (taken) current = null
            resolve(false)
            if (taken && queueWhenTaken) void request(true)
            return undefined
          }
          const held = new Promise<void>((done) => {
            release = done
          })
          setLeader(true)
          resolve(true)
          return held
        })
        .catch((error: unknown) => {
          resolve(false)
          if (current !== mine) return
          current = null
          release = null
          setLeader(false)
          // An AbortError here is the browser taking the lock back. Any other refusal would only repeat, so wait.
          const takenBack = (error as { name?: unknown } | null)?.name === 'AbortError'
          if (takenBack && page.document.visibilityState !== 'hidden') void request(true)
          else waitForReturn()
        })
    })
  }

  function returned(): void {
    if (page.document.visibilityState === 'hidden') return
    stopWaiting()
    if (!current) void request(true)
  }

  function waitForReturn(): void {
    page.addEventListener('pageshow', returned)
    page.document.addEventListener('visibilitychange', returned)
  }

  function stopWaiting(): void {
    page.removeEventListener('pageshow', returned)
    page.document.removeEventListener('visibilitychange', returned)
  }

  function releaseLeadership(): void {
    stopWaiting()
    const dropped = current
    current = null
    dropped?.abort()
    release?.()
    release = null
    setLeader(false)
  }

  return {
    requestLeadership: () => (leader ? Promise.resolve(true) : request(false)),
    releaseLeadership,
    isLeader: () => leader,
    onLeadershipChange: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    dispose: () => {
      releaseLeadership()
      listeners.clear()
    },
  }
}
