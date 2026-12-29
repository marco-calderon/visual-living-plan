import { devices, expect, test, type Page } from '@playwright/test'
import { startHostedServer, type HostedServer } from './fixtures/hostedServer'
import { useOwnPlanServer } from './fixtures/ownServer.ts'
import { progressPayload } from './fixtures/progressPlans'

/** After a swipe the canvases move on and slow down, as a native scroll does on a phone. */

const { viewport, isMobile, hasTouch } = devices['iPhone 13']
test.use({ viewport, isMobile, hasTouch, serviceWorkers: 'block' })

type Point = { x: number; y: number }

/** One finger from one place to another in even steps. It can rest before it leaves. */
async function swipe(page: Page, from: Point, to: Point, rest = 0): Promise<void> {
  const client = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: Point) => client.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] })
  await send('touchStart', from)
  const steps = 8
  for (let step = 1; step <= steps; step += 1) {
    await page.waitForTimeout(12)
    await send('touchMove', { x: from.x + ((to.x - from.x) * step) / steps, y: from.y + ((to.y - from.y) * step) / steps })
  }
  if (rest) await page.waitForTimeout(rest)
  await send('touchEnd')
  await client.detach()
}

/** Where the canvas is, from its own transform. */
const place = (page: Page): Promise<Point> =>
  page.locator('.react-flow__viewport').evaluate((node) => {
    const { m41, m42 } = new DOMMatrix(getComputedStyle(node).transform)
    return { x: m41, y: m42 }
  })

async function settled(page: Page): Promise<Point> {
  let last = await place(page)
  await expect(async () => {
    await page.waitForTimeout(200)
    const before = last
    last = await place(page)
    expect(last).toEqual(before)
  }).toPass()
  return last
}

test.describe('the Detailed view', () => {
  let server: HostedServer
  test.beforeAll(async () => {
    test.setTimeout(240_000)
    server = await startHostedServer('touch-glide', 9521, {})
  })
  test.afterAll(async () => {
    await server?.stop()
  })

  test.beforeEach(async ({ page }) => {
    const signedUp = await page.context().request.post(`${server.url}/api/auth/sign-up/email`, {
      headers: { origin: server.url },
      data: { name: 'Olive Owner', email: `olive-${Date.now()}@example.com`, password: 'invented-password-1' },
    })
    expect(signedUp.ok(), await signedUp.text()).toBe(true)
    const payload = progressPayload()
    for (const plan of payload.plans) plan.url = `${server.url}/plans/${plan.id}/`
    await page.route(/\/api\/account\/changes/, (route) => route.fulfill({ json: { account: 'olive', seq: 1, full: true, agents: [], removed: [], created: [], ...payload } }))
    await page.goto(`${server.url}/dashboard`)
    await expect(page.getByRole('link', { name: 'Trail map offline mode' })).toBeVisible()
    await page.getByRole('button', { name: 'Detailed' }).click()
    await expect(page.locator('.progress-canvas .rf-step').first()).toBeVisible()
    await settled(page)
  })

  test('a sideways swipe moves on after the finger lifts, and ends at the edge of the content', async ({ page }) => {
    const start = await place(page)
    await swipe(page, { x: 300, y: 450 }, { x: 180, y: 450 })
    const end = await settled(page)
    expect(end.x).toBeLessThan(start.x - 120 - 100)
    expect(Math.abs(end.y - start.y)).toBeLessThanOrEqual(1)

    for (let count = 0; count < 6; count += 1) await swipe(page, { x: 340, y: 450 }, { x: 60, y: 450 })
    await settled(page)
    const right = await page.locator('.progress-frame').evaluateAll((frames) => Math.max(...frames.map((frame) => frame.getBoundingClientRect().right)))
    expect(Math.round(right)).toBe(viewport.width - 16)
  })

  test('a finger that rests before it lifts leaves the canvas where it is', async ({ page }) => {
    const start = await place(page)
    await swipe(page, { x: 300, y: 450 }, { x: 180, y: 450 }, 250)
    const end = await settled(page)
    expect(end.x).toBeGreaterThanOrEqual(start.x - 121)
    expect(end.x).toBeLessThan(start.x - 80)
  })

  test('a tap stops the movement and opens nothing, and the next tap opens the step', async ({ page }) => {
    await swipe(page, { x: 340, y: 450 }, { x: 100, y: 450 })
    // Counts the clicks that reach the canvas, wherever the steps are by now.
    await page.evaluate(() => {
      const page = window as Window & { opened?: number }
      page.opened = 0
      document.querySelector('.react-flow__renderer')!.addEventListener('click', () => (page.opened! += 1))
    })
    await page.touchscreen.tap(200, 450)
    const stopped = await place(page)
    await page.waitForTimeout(300)
    expect(await place(page)).toEqual(stopped)
    const opened = () => page.evaluate(() => (window as Window & { opened?: number }).opened)
    expect(await opened()).toBe(0)
    expect(page.url()).toBe(`${server.url}/dashboard`)

    await page.route(/\/plans\//, (route) => route.fulfill({ contentType: 'text/html', body: '<p>The plan</p>' }))
    const step = await page.locator('.progress-canvas .rf-step.is-linked').evaluateAll((steps) => {
      const boxes = steps.map((node) => node.getBoundingClientRect())
      const seen = boxes.find((box) => box.left > 0 && box.right < window.innerWidth && box.top > 200 && box.bottom < window.innerHeight - 100)
      return seen && { x: seen.x + seen.width / 2, y: seen.y + seen.height / 2 }
    })
    expect(step).toBeTruthy()
    await page.touchscreen.tap(step!.x, step!.y)
    await page.waitForURL(/\/plans\//)
  })
})

test.describe('the Workflow tab', () => {
  useOwnPlanServer(9522)

  test('a swipe moves on after the finger lifts, and hard swipes keep the steps in the window', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('tab', { name: 'Workflow' }).click()
    await expect(page.locator('.execution-canvas .react-flow__node').first()).toBeVisible()
    const start = await settled(page)
    await swipe(page, { x: 200, y: 300 }, { x: 200, y: 420 })
    const end = await settled(page)
    expect(end.y).toBeGreaterThan(start.y + 120 + 60)

    // Hard enough to go far past the steps, which are at the limit when the second one starts.
    for (let count = 0; count < 2; count += 1) await swipe(page, { x: 200, y: 250 }, { x: 200, y: 330 })
    await settled(page)
    const seen = await page.locator('.execution-canvas .react-flow__node').evaluateAll((nodes) =>
      nodes.some((node) => {
        const box = node.getBoundingClientRect()
        return box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth
      }),
    )
    expect(seen).toBe(true)
  })
})
