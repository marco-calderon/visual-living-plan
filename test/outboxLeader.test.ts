import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createOutboxLeader } from '../client/offline/outboxLeader.ts'

/** One lock shared by several pages. `take` ends a page's lock the way Safari does when it is left. */
function fakeLocks() {
  let holder: object | null = null
  return function forPage() {
    const me = {}
    let leave: ((error: Error) => void) | null = null
    const request = (async (_name: string, _options: LockOptions, granted: (lock: object | null) => unknown) => {
      if (holder) return granted(null)
      holder = me
      try {
        return await Promise.race([
          granted({}),
          new Promise<never>((_resolve, reject) => {
            leave = reject
          }),
        ])
      } finally {
        holder = null
      }
    }) as unknown as LockManager['request']
    return { locks: { request }, take: () => leave?.(new DOMException('going away', 'AbortError')) }
  }
}

function fakePage() {
  const page = Object.assign(new EventTarget(), {
    document: Object.assign(new EventTarget(), { visibilityState: 'visible' as DocumentVisibilityState }),
  })
  return page as typeof page & Parameters<typeof createOutboxLeader>[1]
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

test('one page leads, and a page that loses its lock stops leading until it is shown again', async () => {
  const forPage = fakeLocks()
  const { locks, take } = forPage()
  const page = fakePage()
  const leader = createOutboxLeader(locks, page)
  const changes: boolean[] = []
  assert.equal(await leader.requestLeadership(), true)
  leader.onLeadershipChange((isLeader) => changes.push(isLeader))
  assert.equal(await createOutboxLeader(forPage().locks, fakePage()).requestLeadership(), false)

  take()
  await settle()
  assert.equal(leader.isLeader(), false)
  assert.deepEqual(changes, [false])

  page.document.visibilityState = 'hidden'
  page.document.dispatchEvent(new Event('visibilitychange'))
  await settle()
  assert.equal(leader.isLeader(), false)

  page.document.visibilityState = 'visible'
  page.dispatchEvent(new Event('pageshow'))
  await settle()
  assert.deepEqual(changes, [false, true])
})

test('a page that comes back leaves the outbox to the page that took over', async () => {
  const forPage = fakeLocks()
  const { locks, take } = forPage()
  const page = fakePage()
  const first = createOutboxLeader(locks, page)
  await first.requestLeadership()
  take()
  await settle()
  const second = createOutboxLeader(forPage().locks, fakePage())
  assert.equal(await second.requestLeadership(), true)
  page.dispatchEvent(new Event('pageshow'))
  await settle()
  assert.equal(first.isLeader(), false)
  assert.equal(second.isLeader(), true)

  second.releaseLeadership()
  await settle()
  assert.equal(await first.requestLeadership(), true)
})

test('a refused lock request means not leading, with no rejection', async () => {
  const request = (() => Promise.reject(new DOMException('not active', 'InvalidStateError'))) as unknown as LockManager['request']
  assert.equal(await createOutboxLeader({ request }, fakePage()).requestLeadership(), false)
})
