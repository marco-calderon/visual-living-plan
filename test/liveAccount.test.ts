import assert from 'node:assert/strict'
import { afterEach, test } from 'bun:test'
import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { SignedOut, watchAccount } from '../client/liveAccount.ts'
import { readAgain } from '../client/queryClient.tsx'
import { SOCKET_PING, SOCKET_PONG } from '../src/socketPing.ts'

const scope = globalThis as unknown as Record<string, unknown>
const saved = ['window', 'document', 'navigator', 'WebSocket'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
let end = () => {}

afterEach(() => {
  end()
  end = () => {}
  for (const [name, value] of saved) {
    if (value) Object.defineProperty(globalThis, name, value)
    else delete scope[name]
  }
})

const flush = () => Bun.sleep(0)

/** A page with timers that run only when the test asks. */
function openPage(read: () => Promise<boolean>) {
  const timers = new Map<number, { run: () => void; repeat: boolean }>()
  let last = 0
  const add = (repeat: boolean) => (run: () => void) => {
    timers.set((last += 1), { run, repeat })
    return last
  }
  const clear = (id: number) => void timers.delete(id)
  const window = Object.assign(new EventTarget(), {
    location: { href: 'https://plans.example/dashboard' },
    setTimeout: add(false),
    setInterval: add(true),
    clearTimeout: clear,
    clearInterval: clear,
  })
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const sockets: Socket[] = []
  class Socket extends EventTarget {
    static OPEN = 1
    readyState = 0
    sent: string[] = []
    constructor() {
      super()
      sockets.push(this)
    }
    send(data: string) {
      this.sent.push(data)
    }
    close() {
      this.readyState = 3
    }
    accept() {
      this.readyState = 1
      this.dispatchEvent(new Event('open'))
    }
    hear(data: string) {
      this.dispatchEvent(new MessageEvent('message', { data }))
    }
    lose(code: number) {
      this.dispatchEvent(Object.assign(new Event('close'), { code }))
    }
  }
  for (const [name, value] of Object.entries({ window, document, navigator: { onLine: true }, WebSocket: Socket }))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  end = watchAccount(read)
  return {
    window,
    document,
    sockets,
    beat: () => [...timers.values()].filter((timer) => timer.repeat).forEach((timer) => timer.run()),
    /** Runs the waits that are due now. */
    wait: async () => {
      for (const [id, timer] of [...timers]) {
        if (timer.repeat) continue
        timers.delete(id)
        timer.run()
      }
      await flush()
    },
  }
}

test('a hidden page keeps a connection that answers, and replaces a dead one only when it is visible again', async () => {
  const page = openPage(async () => true)
  page.sockets[0].accept()
  page.sockets[0].hear(SOCKET_PONG)
  page.document.visibilityState = 'hidden'
  for (let minute = 0; minute < 5; minute += 1) {
    page.beat()
    assert.equal(page.sockets[0].sent.at(-1), SOCKET_PING)
    page.sockets[0].hear(SOCKET_PONG)
  }
  assert.equal(page.sockets.length, 1)

  page.beat()
  page.beat()
  await page.wait()
  assert.equal(page.sockets[0].readyState, 3)
  assert.equal(page.sockets.length, 1)
  page.document.visibilityState = 'visible'
  page.document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(page.sockets.length, 2)
})

test('a visible page replaces a connection that does not answer', async () => {
  const page = openPage(async () => true)
  page.sockets[0].accept()
  page.beat()
  await page.wait()
  assert.equal(page.sockets.length, 2)
})

test('a signed-out page stops asking until someone uses it', async () => {
  let reads = 0
  const page = openPage(async () => {
    reads += 1
    throw new SignedOut()
  })
  // The host refuses each socket, and the third refusal makes the page read.
  for (let refusal = 0; refusal < 3; refusal += 1) {
    page.sockets.at(-1)?.lose(1006)
    if (refusal < 2) await page.wait()
  }
  await flush()
  await page.wait()
  await page.wait()
  assert.equal(page.sockets.length, 3)
  assert.equal(reads, 1)
  page.window.dispatchEvent(new Event('focus'))
  await flush()
  assert.equal(page.sockets.length, 4)
  assert.equal(reads, 2)
})

test('a visible page that gave way to a newer one connects again when someone uses it', async () => {
  let reads = 0
  const page = openPage(async () => Boolean((reads += 1)))
  page.sockets[0].lose(4000)
  await page.wait()
  assert.equal(page.sockets.length, 1)
  page.window.dispatchEvent(new Event('pointerdown'))
  assert.equal(page.sockets.length, 2)
  assert.equal(reads, 1)
})

test('a change during the first read of a page brings a second read', async () => {
  const client = new QueryClient()
  const answers: Array<(plans: string) => void> = []
  const observer = new QueryObserver(client, {
    queryKey: ['plans'],
    queryFn: () => new Promise<{ plans: string; offline: boolean }>((done) => answers.push((plans) => done({ plans, offline: false }))),
  })
  const stop = observer.subscribe(() => undefined)
  await flush()
  const reached = readAgain(client, ['plans'])
  answers[0]('before')
  await flush()
  assert.equal(observer.getCurrentResult().data?.plans, 'before')
  assert.equal(answers.length, 2)
  answers[1]('after')
  assert.equal(await reached, true)
  assert.equal(observer.getCurrentResult().data?.plans, 'after')
  stop()
  client.clear()
})
