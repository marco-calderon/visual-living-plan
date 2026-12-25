import { expect, test } from '@playwright/test'
import { useOwnPlanServer } from './fixtures/ownServer.ts'

useOwnPlanServer(9494)

type LeaveWindow = Window & {
  __livingPlanOffline?: { hydrated?: boolean }
  __rejections?: string[]
}

const OUTBOX_LOCK = 'offline-executor-leader'

test('leaving a page the way Safari does rejects nothing, and coming back takes the outbox again', async ({ page }) => {
  // Safari gives up a page's locks as the person leaves and rejects each lock request with an
  // AbortError (WebLockManager::clientIsGoingAway in WebKit). Chromium keeps them, so act it out.
  await page.addInitScript(() => {
    const rejections: string[] = []
    ;(window as LeaveWindow).__rejections = rejections
    window.addEventListener('unhandledrejection', (event) => rejections.push(String(event.reason)))
    const request = navigator.locks.request.bind(navigator.locks) as (name: string, options: LockOptions, granted: LockGrantedCallback<unknown>) => Promise<unknown>
    const leave = new Set<(error: DOMException) => void>()
    navigator.locks.request = ((name: string, ...rest: [LockGrantedCallback<unknown>] | [LockOptions, LockGrantedCallback<unknown>]) => {
      const granted = rest.at(-1) as LockGrantedCallback<unknown>
      const options = rest.length > 1 ? (rest[0] as LockOptions) : {}
      let left: (error: DOMException) => void = () => undefined
      const gone = new Promise<never>((_resolve, reject) => {
        left = reject
      })
      leave.add(left)
      gone.catch(() => undefined)
      const held = request(name, options, (lock) => Promise.race([granted(lock), gone]))
      return Promise.race([held, gone]).finally(() => leave.delete(left))
    }) as typeof navigator.locks.request
    window.addEventListener('pagehide', () => {
      for (const reject of leave) reject(new DOMException('Promise was rejected because the browsing context is going away', 'AbortError'))
    })
  })
  await page.goto('/')
  await page.waitForFunction(() => Boolean((window as LeaveWindow).__livingPlanOffline?.hydrated))
  const holdsOutbox = () =>
    page.evaluate(async (name) => (await navigator.locks.query()).held?.some((lock) => lock.name === name) ?? false, OUTBOX_LOCK)
  await expect.poll(holdsOutbox).toBe(true)

  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))
  await expect.poll(holdsOutbox).toBe(false)
  // An unhandled rejection is announced in a later task.
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => (window as LeaveWindow).__rejections)).toEqual([])

  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await expect.poll(holdsOutbox).toBe(true)
})
