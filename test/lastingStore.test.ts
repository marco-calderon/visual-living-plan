import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { OfflineHandle } from '../client/offline/engine.ts'
import { openLastingStore } from '../client/offline/lastingStore.ts'

type Opened = {
  signal: AbortSignal
  returning: boolean
  finish: () => void
  fail: () => void
  sent: unknown[]
  live: unknown[]
  change: () => void
}

/** Device stores that open when the test says so. */
function stores() {
  const opened: Opened[] = []
  const open = (signal: AbortSignal, returning: boolean) =>
    new Promise<OfflineHandle>((resolve, reject) => {
      const listeners = new Set<() => void>()
      const store: Opened = {
        signal,
        returning,
        sent: [],
        live: [],
        change: () => listeners.forEach((listener) => listener()),
        fail: () => reject(new Error('no database')),
        finish: () =>
          resolve({
            available: true,
            hydrated: true,
            pendingCount: () => number,
            subscribe: (listener: () => void) => {
              listeners.add(listener)
              return () => listeners.delete(listener)
            },
            noteLive: (_event: string, data: unknown) => store.live.push(data),
            submit: async ({ body }: { body: unknown }) => {
              store.sent.push(body)
              return { ok: true, status: 200, body: null, text: '' }
            },
          } as unknown as OfflineHandle),
      }
      const number = opened.push(store)
    })
  return { open, opened }
}

const leave = (page: EventTarget) => page.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }))
const comeBack = (page: EventTarget) => page.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
const comment = (body: unknown) => ({ kind: 'comment' as const, path: '/api/comments', body })

async function openPage(direct: unknown[] = []) {
  const page = new EventTarget()
  const { open, opened } = stores()
  const handle = openLastingStore(
    open,
    async ({ body }) => {
      direct.push(body)
      return { ok: true, status: 200, body: null, text: '' }
    },
    page as unknown as Window,
  )
  return { page, opened, handle }
}

test('changes made after coming back wait for a new store and go there', async () => {
  const { page, opened, handle } = await openPage()
  opened[0]!.finish()
  const store = (await handle)!
  await store.submit(comment('before'))
  let paints = 0
  store.subscribe(() => {
    paints += 1
  })

  leave(page)
  assert.equal(opened[0]!.signal.aborted, true)
  comeBack(page)
  const sent = [store.submit(comment('one')), store.submit(comment('two'))]
  store.noteLive('comment', 'live')
  assert.equal(store.pendingCount(), 1, 'reads show the last store until the new one is open')
  opened[1]!.finish()
  await Promise.all(sent)

  assert.deepEqual(opened.map((entry) => entry.returning), [false, true])
  assert.deepEqual(opened.map((entry) => entry.sent), [['before'], ['one', 'two']])
  assert.deepEqual(opened[1]!.live, ['live'])
  assert.equal(store.pendingCount(), 2)
  assert.equal(paints, 1)
  opened[0]!.change()
  assert.equal(paints, 1, 'a closed store no longer paints')
  opened[1]!.change()
  assert.equal(paints, 2)
})

test('a page left while its store is opening gets one when it comes back', async () => {
  const { page, opened, handle } = await openPage()
  leave(page)
  opened[0]!.fail()
  await settle()
  comeBack(page)
  leave(page)
  comeBack(page)
  // The attempt that was given up answers late.
  opened[1]!.finish()
  await settle()
  opened[2]!.finish()
  const store = (await handle)!
  await store.submit(comment('one'))
  assert.deepEqual(opened.map((entry) => entry.sent), [[], [], ['one']])
})

test('a change waits through a return that ends before its store opens', async () => {
  const direct: unknown[] = []
  const { page, opened, handle } = await openPage(direct)
  opened[0]!.finish()
  const store = (await handle)!
  leave(page)
  comeBack(page)
  const sent = store.submit(comment('one'))
  // The loads of a page that is being left fail before the page hears of it.
  opened[1]!.fail()
  await settle()
  leave(page)
  comeBack(page)
  opened[2]!.finish()
  await sent
  assert.deepEqual(direct, [])
  assert.deepEqual(opened[2]!.sent, ['one'])
})

test('a store that does not open again sends straight away, and the next return tries again', async () => {
  const direct: unknown[] = []
  const { page, opened, handle } = await openPage(direct)
  opened[0]!.finish()
  const store = (await handle)!
  leave(page)
  comeBack(page)
  opened[1]!.fail()
  await store.submit(comment('one'))
  assert.equal(store.available, false)
  assert.deepEqual(direct, ['one'])

  leave(page)
  comeBack(page)
  opened[2]!.finish()
  await store.submit(comment('two'))
  assert.equal(store.available, true)
  assert.deepEqual(opened[2]!.sent, ['two'])
})

test('a browser without a store gets none, and a normal page load opens it once', async () => {
  const without = await openPage()
  without.opened[0]!.fail()
  assert.equal(await without.handle, null)

  const { page, opened, handle } = await openPage()
  opened[0]!.finish()
  await handle
  page.dispatchEvent(new Event('pageshow'))
  assert.equal(opened.length, 1)
})
