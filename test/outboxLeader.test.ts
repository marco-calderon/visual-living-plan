import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createOutboxLeader } from '../client/offline/outboxLeader.ts'

type Entry = { lock: () => void; reject: (error: Error) => void }

/** One lock and its queue, shared by several pages. */
function sharedLock() {
  let holder: Entry | null = null
  const queue: Entry[] = []
  let requests = 0
  const next = () => {
    holder = queue.shift() ?? null
    holder?.lock()
  }
  function forPage() {
    const mine = new Set<Entry>()
    const request = (async (_name: string, options: LockOptions, granted: (lock: object | null) => unknown) => {
      requests += 1
      await Promise.resolve()
      if (options.ifAvailable && holder) return granted(null)
      return new Promise((resolve, reject) => {
        const entry: Entry = {
          reject,
          lock: () => {
            void Promise.resolve(granted({})).then(() => {
              resolve(undefined)
              if (holder === entry) next()
            })
          },
        }
        mine.add(entry)
        options.signal?.addEventListener('abort', () => {
          if (queue.includes(entry)) queue.splice(queue.indexOf(entry), 1)
          reject(options.signal?.reason)
        })
        queue.push(entry)
        if (!holder) next()
      })
    }) as unknown as LockManager['request']
    /** Safari: the lock goes at once, and the page hears of it when the returned function is called. */
    function leave() {
      const entries = [...mine]
      mine.clear()
      for (const entry of entries) {
        if (queue.includes(entry)) queue.splice(queue.indexOf(entry), 1)
        if (holder === entry) next()
      }
      return () => entries.forEach((entry) => entry.reject(new DOMException('going away', 'AbortError')))
    }
    return { locks: { request }, leave }
  }
  return { forPage, requests: () => requests }
}

function fakePage() {
  const page = Object.assign(new EventTarget(), {
    document: Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState }),
  })
  return page as typeof page & Parameters<typeof createOutboxLeader>[1]
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

test('a page that hears it lost the lock after it is shown again leads again', async () => {
  const { locks, leave } = sharedLock().forPage()
  const page = fakePage()
  const leader = createOutboxLeader(locks, page)
  const changes: boolean[] = []
  assert.equal(await leader.requestLeadership(), true)
  leader.onLeadershipChange((isLeader) => changes.push(isLeader))

  const hear = leave()
  page.dispatchEvent(new Event('pageshow'))
  hear()
  await settle()
  assert.deepEqual(changes, [false, true])
  assert.equal(leader.isLeader(), true)
})

test('a page that hears of it while hidden waits until it is shown', async () => {
  const { locks, leave } = sharedLock().forPage()
  const page = fakePage()
  const leader = createOutboxLeader(locks, page)
  await leader.requestLeadership()
  page.document.visibilityState = 'hidden'
  leave()()
  page.document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  assert.equal(leader.isLeader(), false)

  page.document.visibilityState = 'visible'
  page.document.dispatchEvent(new Event('visibilitychange'))
  page.dispatchEvent(new Event('pageshow'))
  await settle()
  assert.equal(leader.isLeader(), true)
})

test('only one page leads, and a page that came back takes over when the other one closes', async () => {
  const shared = sharedLock()
  const { locks, leave } = shared.forPage()
  const first = createOutboxLeader(locks, fakePage())
  await first.requestLeadership()
  const hear = leave()
  const second = createOutboxLeader(shared.forPage().locks, fakePage())
  assert.equal(await second.requestLeadership(), true)
  hear()
  await settle()
  assert.equal(first.isLeader(), false)

  second.releaseLeadership()
  await settle()
  assert.equal(second.isLeader(), false)
  assert.equal(first.isLeader(), true)
})

test('a page that gives up while it waits never leads', async () => {
  const shared = sharedLock()
  const { locks, leave } = shared.forPage()
  const first = createOutboxLeader(locks, fakePage())
  await first.requestLeadership()
  const hear = leave()
  const second = createOutboxLeader(shared.forPage().locks, fakePage())
  await second.requestLeadership()
  hear()
  await settle()
  first.releaseLeadership()
  second.releaseLeadership()
  await settle()
  assert.equal(first.isLeader(), false)
})

test('a refused request is not repeated until the page is shown', async () => {
  let requests = 0
  const request = (() => {
    requests += 1
    return Promise.reject(new DOMException('not active', 'InvalidStateError'))
  }) as unknown as LockManager['request']
  const page = fakePage()
  assert.equal(await createOutboxLeader({ request }, page).requestLeadership(), false)
  await settle()
  assert.equal(requests, 1)
  page.dispatchEvent(new Event('pageshow'))
  await settle()
  assert.equal(requests, 2)
})

test('a new leader on a page that came back takes its turn after the tab that leads', async () => {
  const shared = sharedLock()
  const other = createOutboxLeader(shared.forPage().locks, fakePage())
  await other.requestLeadership()
  const plain = createOutboxLeader(shared.forPage().locks, fakePage())
  const back = createOutboxLeader(shared.forPage().locks, fakePage(), true)
  assert.equal(await plain.requestLeadership(), false)
  assert.equal(await back.requestLeadership(), false)

  other.releaseLeadership()
  await settle()
  assert.equal(plain.isLeader(), false)
  assert.equal(back.isLeader(), true)
})
