import { SOCKET_PING, SOCKET_PONG } from '../src/socketPing.ts'

/**
 * The live connection of a page that lists the account's plans. The host says only that something
 * changed, and `read` gets the changes. So one path brings the data, and nothing is missed: the page
 * also reads each time the connection opens, and each time someone comes back to it.
 *
 * A hidden page keeps the connection, which costs nothing while no plan changes, but it reads only
 * when it is visible again. If it loses the connection, it opens a new one then. A page whose plans
 * do not change reads nothing.
 */

/** The host closes with this code when the account has too many open pages. The same number as in src/host/accountObject.ts. */
const REPLACED_CODE = 4000
const PING_MS = 20_000
/** Browsers run the timers of a hidden page once a minute, so a good connection can be quiet for that long. */
const QUIET_MS = 70_000
/** An agent can write many times in a second. The page reads the first change at once and the rest together. */
export const READ_GAP_MS = 500
const MAX_WAIT_MS = 60_000

/** How long to wait after a failure. Doubles from one second, up to a minute. */
export function liveRetryDelay(failures: number): number {
  return Math.min(MAX_WAIT_MS, 1000 * 2 ** Math.max(0, failures))
}

/** The person is signed out. `read` throws this, and the page stops asking until someone uses it again. */
export class SignedOut extends Error {}

/** `read` answers false when it did not reach the host, and it is tried again. Returns a function that ends the connection. */
export function watchAccount(read: () => Promise<boolean>): () => void {
  const ending = new AbortController()
  const { signal } = ending
  let socket: WebSocket | null = null
  let beat = 0
  let heardAt = 0
  let unanswered = false
  let drops = 0
  let retry = 0
  /** Something may have changed since the last read. */
  let due = false
  let reading = false
  let misses = 0
  let pause = 0
  /** The page is in the back-forward cache, another page took its place, or the person is signed out. */
  let resting = false

  function changed(): void {
    due = true
    readIfDue()
  }

  function readIfDue(): void {
    if (!due || reading || pause || signal.aborted || !navigator.onLine || document.visibilityState !== 'visible') return
    due = false
    reading = true
    void read()
      .catch((error: unknown) => (error instanceof SignedOut ? null : false))
      .then((reached) => {
        reading = false
        if (signal.aborted) return
        if (reached === null) {
          resting = true
          drop()
          return
        }
        if (!reached) due = true
        const wait = reached ? READ_GAP_MS : liveRetryDelay(misses)
        misses = reached ? 0 : misses + 1
        pause = window.setTimeout(() => {
          pause = 0
          readIfDue()
        }, wait)
      })
  }

  /** Someone is here again, so a wait after a failure ends. */
  function readNow(): void {
    window.clearTimeout(pause)
    pause = 0
    misses = 0
    changed()
  }

  function open(): void {
    if (signal.aborted || resting || socket || !navigator.onLine) return
    const url = new URL('/api/account/live', window.location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const next = new WebSocket(url)
    socket = next
    heardAt = Date.now()
    // True from the start, so a socket that does not open in time is replaced too.
    unanswered = true
    const ping = () => {
      unanswered = true
      next.send(SOCKET_PING)
    }
    beat = window.setInterval(() => {
      // Sleep or a network change can leave a socket that looks open and is not.
      if (unanswered) lost()
      else ping()
    }, PING_MS)
    next.addEventListener('open', () => {
      if (socket !== next) return
      ping()
      changed()
    })
    next.addEventListener('message', ({ data }) => {
      if (socket !== next) return
      heardAt = Date.now()
      unanswered = false
      drops = 0
      if (data !== SOCKET_PONG) changed()
    })
    next.addEventListener('close', ({ code }) => {
      if (socket !== next) return
      if (code === REPLACED_CODE) {
        resting = true
        drop()
      } else lost()
    })
  }

  /** Opens a new connection after a wait. A hidden page does it when it is visible again. */
  function lost(): void {
    drop()
    if (document.visibilityState !== 'visible') return
    retry = window.setTimeout(open, liveRetryDelay(drops))
    drops += 1
    // A refused socket does not say why. One read tells whether the person is signed out.
    if (drops === 3) changed()
  }

  function drop(): void {
    window.clearInterval(beat)
    window.clearTimeout(retry)
    const old = socket
    socket = null
    old?.close()
  }

  function reconnect(): void {
    drop()
    drops = 0
    resting = false
    open()
  }

  /** Someone uses a page that stopped asking. */
  function wake(): void {
    if (!resting) return
    reconnect()
    readNow()
  }

  const listen = { signal }
  window.addEventListener('focus', wake, listen)
  window.addEventListener('pointerdown', wake, listen)
  window.addEventListener('online', () => {
    reconnect()
    readNow()
  }, listen)
  window.addEventListener('offline', drop, listen)
  window.addEventListener('pagehide', () => {
    resting = true
    drop()
  }, listen)
  window.addEventListener('pageshow', ({ persisted }) => {
    if (!persisted) return
    reconnect()
    readNow()
  }, listen)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    if (!socket || Date.now() - heardAt > QUIET_MS) reconnect()
    readNow()
  }, listen)
  open()

  return () => {
    ending.abort()
    window.clearTimeout(pause)
    drop()
  }
}
