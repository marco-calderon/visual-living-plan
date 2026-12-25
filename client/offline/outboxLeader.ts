import type { LeaderElection } from '@tanstack/offline-transactions'

/** The name TanStack's own leader uses, so a tab still on an older version is counted too. */
export const OUTBOX_LOCK = 'offline-executor-leader'

type OutboxPage = Pick<Window, 'addEventListener' | 'removeEventListener'> & {
  document: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>
}

/**
 * Elects the one tab that sends the outbox, with a Web Lock held for as long as the page lives.
 *
 * Safari takes a page's locks away when the person leaves it, and rejects the lock request with an
 * AbortError. TanStack's `WebLocksLeader` does not handle that request, so every such exit was an
 * unhandled DOMException, and a page restored from the back-forward cache still counted itself as
 * leader without the lock. Here a lost lock ends the leadership, and the page asks again on return.
 */
export function createOutboxLeader(locks: Pick<LockManager, 'request'>, page: OutboxPage): LeaderElection & { dispose: () => void } {
  const listeners = new Set<(isLeader: boolean) => void>()
  let leader = false
  let release: (() => void) | null = null
  let requesting: Promise<boolean> | null = null

  function setLeader(next: boolean): void {
    if (leader === next) return
    leader = next
    for (const listener of listeners) listener(next)
  }

  function request(): Promise<boolean> {
    if (requesting) return requesting
    const asked = new Promise<boolean>((resolve) => {
      const answer = (won: boolean) => {
        setLeader(won)
        resolve(won)
      }
      locks
        .request(OUTBOX_LOCK, { mode: 'exclusive', ifAvailable: true }, (lock) => {
          if (!lock) return answer(false)
          const held = new Promise<void>((done) => {
            release = done
          })
          answer(true)
          return held
        })
        .catch(() => {
          // The browser took the lock back, or would not give one to a page that is going away.
          release = null
          answer(false)
          waitForReturn()
        })
    })
    requesting = asked
    void asked.then(() => {
      requesting = null
    })
    return asked
  }

  function returned(): void {
    if (page.document.visibilityState === 'hidden') return
    stopWaiting()
    void request()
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
    release?.()
    release = null
    setLeader(false)
  }

  return {
    requestLeadership: () => (leader ? Promise.resolve(true) : request()),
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
