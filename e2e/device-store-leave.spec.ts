import { expect, test } from '@playwright/test'
import { useOwnPlanServer } from './fixtures/ownServer.ts'

useOwnPlanServer(9494)

type LeaveWindow = Window & {
  __livingPlanOffline?: {
    hydrated?: boolean
    pendingCount?: () => number
    submit?: (input: { kind: string; path: string; body: unknown }) => Promise<unknown>
  }
  __rejections?: string[]
}

const OUTBOX_LOCK = 'offline-executor-leader'

test('a page restored the way Safari does it rejects nothing, and keeps a change made without a network', async ({ page, context }) => {
  // Safari takes a page's locks as the page goes into the back-forward cache, and rejects each lock
  // request with an AbortError once the page is back, after `pageshow` (WebLockManager::clientIsGoingAway
  // in WebKit). Chromium keeps them, so act it out.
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
    window.addEventListener('pageshow', (event) => {
      if (!event.persisted) return
      setTimeout(() => {
        for (const reject of leave) reject(new DOMException('Promise was rejected because the browsing context is going away', 'AbortError'))
      }, 0)
    })
  })
  await page.goto('/')
  await page.waitForFunction(() => Boolean((window as LeaveWindow).__livingPlanOffline?.hydrated))
  const holdsOutbox = () =>
    page.evaluate(async (name) => (await navigator.locks.query()).held?.some((lock) => lock.name === name) ?? false, OUTBOX_LOCK)
  await expect.poll(holdsOutbox).toBe(true)

  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  })
  // An unhandled rejection is announced in a later task.
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => (window as LeaveWindow).__rejections)).toEqual([])
  await expect.poll(holdsOutbox).toBe(true)

  // Only the tab that leads keeps a change it cannot send.
  await context.route('**/api/comments', (route) => route.abort())
  await page.evaluate(() =>
    (window as LeaveWindow).__livingPlanOffline?.submit?.({
      kind: 'comment',
      path: '/api/comments',
      body: { partId: 'choice:fail-mode/prompt', kind: 'part', text: 'Written after coming back', excerpt: '' },
    }),
  )
  expect(await page.evaluate(() => (window as LeaveWindow).__livingPlanOffline?.pendingCount?.())).toBe(1)

  await context.unroute('**/api/comments')
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  const sent = async () => {
    const plan = (await (await page.request.get('/api/plan')).json()) as { comments?: Array<{ text?: string }> }
    return (plan.comments ?? []).filter((comment) => comment.text === 'Written after coming back').length
  }
  await expect.poll(sent, { timeout: 20_000 }).toBe(1)
})
