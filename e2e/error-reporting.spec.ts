import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'
import packageJson from '../package.json' with { type: 'json' }
import { startHostedServer, type HostedServer } from './fixtures/hostedServer'

/** Words a report must never carry: a plan id, a token, a title, a comment, an address. */
const PRIVATE = ['plan1234secret', 'tok_abc123', 'Rate limiting', 'Acme launch', 'ada@example.com']

const PRIVATE_QUERY = '?token=tok_abc123&plan=plan1234secret#Acme-launch'

type Report = { event: string; properties: Record<string, unknown> & { $exception_list: Array<{ type: string; value: string; mechanism: { handled: boolean } }> } }

type StorageWindow = Window & { __storageWrites?: string[] }

/** Answers every PostHog request here, so no test sends anything, and collects what was sent. */
async function interceptPostHog(page: Page) {
  const requests: string[] = []
  const reports: Report[] = []
  const bodies: string[] = []
  await page.route(/posthog\.com/, async (route) => {
    const request = route.request()
    requests.push(request.url())
    const body = request.postDataBuffer()
    if (body) {
      const text = (body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body).toString('utf8')
      bodies.push(text)
      const sent = JSON.parse(text) as Report | Report[] | { batch: Report[] }
      reports.push(...(Array.isArray(sent) ? sent : 'batch' in sent ? sent.batch : [sent]))
    }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"status":1}' })
  })
  return { requests, reports, bodies }
}

/** PostHog drops events from automated browsers, so the page must not look like one. */
async function lookLikeAPerson(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false })
    Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined })
  })
}

async function recordStorageWrites(page: Page) {
  await page.addInitScript(() => {
    const writes: string[] = []
    ;(window as StorageWindow).__storageWrites = writes
    const setItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      writes.push(key)
      setItem.call(this, key, value)
    }
    const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie')!
    Object.defineProperty(document, 'cookie', {
      get: () => cookie.get!.call(document) as string,
      set: (value: string) => {
        writes.push(`cookie ${value}`)
        cookie.set!.call(document, value)
      },
    })
  })
}

function throwUncaught(page: Page) {
  return page.evaluate(() => {
    setTimeout(() => {
      throw new TypeError('Acme launch of plan1234secret failed for ada@example.com')
    }, 0)
  })
}

function rejectPromise(page: Page) {
  return page.evaluate(() => {
    void Promise.reject(new RangeError('Rate limiting tok_abc123'))
  })
}

test.use({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36' })

test.describe('the hosted app with a PostHog key', () => {
  let server: HostedServer

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    server = await startHostedServer('posthog-key', 9495, { POSTHOG_KEY: 'phc_e2e', POSTHOG_REGION: 'eu', WORKERS_CI_BRANCH: 'main' })
  })
  test.afterAll(() => server?.stop())

  test('sends one cleaned report for each uncaught error, rejection and React error', async ({ page, context }) => {
    const { requests, reports, bodies } = await interceptPostHog(page)
    await lookLikeAPerson(page)
    await recordStorageWrites(page)
    // The plan page sets this in a layout effect. Throwing there is an error React hands to the page's error boundary.
    await page.addInitScript(() => {
      Object.defineProperty(window, '__LIVE_PLAN_BASE__', {
        configurable: true,
        set() {
          delete (window as { __LIVE_PLAN_BASE__?: string }).__LIVE_PLAN_BASE__
          throw new Error('Acme launch for ada@example.com')
        },
      })
    })
    await page.goto(`${server.url}/local${PRIVATE_QUERY}`)
    await expect.poll(() => reports.length, { timeout: 15_000 }).toBe(1)
    expect(reports[0]?.properties.$exception_list[0]).toMatchObject({ type: 'Error', value: 'Message removed', mechanism: { handled: true } })

    await throwUncaught(page)
    await rejectPromise(page)
    await expect.poll(() => reports.length, { timeout: 15_000 }).toBe(3)
    // PostHog sends in batches a few seconds apart. Nothing may follow.
    await page.waitForTimeout(4_000)
    expect(reports).toHaveLength(3)
    expect(reports.slice(1).map((report) => report.properties.$exception_list[0]?.type).sort()).toEqual(['RangeError', 'TypeError'])

    for (const report of reports) {
      expect(report.event).toBe('$exception')
      expect(report.properties).toMatchObject({
        app: 'visual-living-plan',
        environment: 'production',
        app_version: packageJson.version,
        $process_person_profile: false,
        $current_url: `${server.url}/local`,
      })
    }
    for (const text of [...bodies, ...requests]) for (const word of PRIVATE) expect(text).not.toContain(word)
    expect(requests.every((url) => url.startsWith('https://eu.i.posthog.com/'))).toBe(true)

    const writes = await page.evaluate(() => (window as StorageWindow).__storageWrites ?? [])
    expect(writes.filter((key) => /posthog|ph_|phc_|dmn_chk/i.test(key))).toEqual([])
    expect(await context.cookies()).toEqual([])
  })

  test('sends nothing while the page works, and nothing from the desktop app', async ({ page }) => {
    const { requests } = await interceptPostHog(page)
    await lookLikeAPerson(page)
    await page.goto(`${server.url}/login`)
    await page.waitForLoadState('networkidle')
    await page.getByLabel('Email').click()
    await page.waitForTimeout(4_000)
    expect(requests).toEqual([])

    await page.addInitScript(() => {
      ;(window as { __LIVING_PLAN_DESKTOP__?: object }).__LIVING_PLAN_DESKTOP__ = { platform: 'macos', chrome: 'overlay' }
    })
    await page.goto(`${server.url}/login`)
    await page.waitForLoadState('networkidle')
    await throwUncaught(page)
    await page.waitForTimeout(4_000)
    expect(requests).toEqual([])
  })
})

test.describe('the hosted app without a PostHog key', () => {
  let server: HostedServer

  test.beforeAll(async () => {
    test.setTimeout(180_000)
    server = await startHostedServer('no-posthog-key', 9496, { WORKERS_CI_BRANCH: 'main' })
  })
  test.afterAll(() => server?.stop())

  test('has no PostHog code and sends nothing', async ({ page }) => {
    const assets = join(server.clientDir, 'assets')
    for (const name of await readdir(assets)) {
      expect(name).not.toMatch(/posthog/i)
      if (name.endsWith('.js')) expect((await readFile(join(assets, name), 'utf8')).includes('i.posthog.com'), name).toBe(false)
    }
    const { requests } = await interceptPostHog(page)
    await lookLikeAPerson(page)
    await page.goto(`${server.url}/local`)
    await page.waitForLoadState('networkidle')
    await throwUncaught(page)
    await rejectPromise(page)
    await page.waitForTimeout(4_000)
    expect(requests).toEqual([])
  })
})

test('the local service reports to its own log and not to PostHog', async ({ page }) => {
  const { requests } = await interceptPostHog(page)
  await lookLikeAPerson(page)
  await page.goto('/')
  const logged = page.waitForRequest((request) => request.url().endsWith('/api/logs') && (request.postData() ?? '').includes('Acme launch'))
  await throwUncaught(page)
  await logged
  await page.waitForTimeout(4_000)
  expect(requests).toEqual([])
})
