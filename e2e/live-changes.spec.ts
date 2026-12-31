import { expect, test, type Page, type WebSocketRoute } from '@playwright/test'
import type { ProgressPayload, ProgressPlan } from '../src/planSteps'
import { startHostedServer, type HostedServer } from './fixtures/hostedServer'
import { progressPayload, progressPlan } from './fixtures/progressPlans'
import { showAllPlans } from '../test/showAllPlans.ts'

let server: HostedServer

test.beforeAll(async () => {
  test.setTimeout(240_000)
  server = await startHostedServer('live-changes', 9496, {})
})

test.afterAll(async () => {
  await server?.stop()
})

test.use({ serviceWorkers: 'block', viewport: { width: 1280, height: 1200 } })

type Dashboard = {
  plan: (id: string) => ProgressPlan
  payload: ProgressPayload
  /** Tells the page that the plans changed, and waits until it has read them. */
  push: () => Promise<void>
  /** 0 holds every animation at its first frame. */
  speed: (rate: number) => Promise<void>
}

async function open(page: Page, view: 'General' | 'Detailed'): Promise<Dashboard> {
  await showAllPlans(page)
  const response = await page.context().request.post(`${server.url}/api/auth/sign-up/email`, {
    headers: { origin: server.url },
    data: { name: 'Olive Owner', email: `olive-${Date.now()}@example.com`, password: 'invented-password-1' },
  })
  expect(response.ok(), await response.text()).toBe(true)
  const payload = progressPayload()
  for (const plan of payload.plans) plan.url = `${server.url}/plans/${plan.id}/`
  let seq = 1
  let socket: WebSocketRoute | undefined
  await page.routeWebSocket(/\/api\/account\/live/, (opened) => {
    socket = opened
    opened.onMessage(() => opened.send('pong'))
  })
  await page.route(/\/api\/account\/changes/, (route) => route.fulfill({ json: { account: 'olive', seq, full: true, agents: [], removed: [], created: [], ...payload } }))
  await page.goto(`${server.url}/dashboard`)
  await expect(page.getByRole('link', { name: 'Trail map offline mode' })).toBeVisible()
  if (view === 'Detailed') {
    await page.getByRole('button', { name: 'Detailed' }).click()
    await expect(page.locator('.progress-canvas .rf-step').first()).toBeVisible()
  }
  // The first rows and the zoom have come to rest, and changes count as live.
  await page.waitForTimeout(1200)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Animation.enable')
  return {
    payload,
    plan: (id) => payload.plans.find((plan) => plan.id === id)!,
    push: async () => {
      seq += 1
      const read = page.waitForResponse(/\/api\/account\/changes/)
      socket!.send('changed')
      await read
      await page.waitForTimeout(150)
    },
    speed: async (playbackRate) => {
      await cdp.send('Animation.setPlaybackRate', { playbackRate })
    },
  }
}

function finishStep(plan: ProgressPlan, index: number): void {
  plan.steps!.nodes[index]!.status = 'done'
  plan.steps!.nodes[index + 1]!.status = 'active'
  plan.phaseDone += 1
}

/** The agent asks for an answer, which puts the plan first. */
function ask(plan: ProgressPlan): void {
  plan.steps!.nodes[3]!.status = 'done'
  plan.steps!.nodes[4]!.asks = true
  plan.pendingCount = 1
}

const newPlan = () => progressPlan('markers', 'Paint the trail markers', 'Trail guide', 0, [['Choose the colors', 'Phase', 'active'], ['Order the paint', 'Phase', 'pending']])

/** Where each item is in the window, by its name. */
const places = (page: Page, items: string) =>
  page.locator(items).evaluateAll((all) =>
    Object.fromEntries(
      all.map((item) => {
        const { x, y } = item.getBoundingClientRect()
        const { plan, project, id } = (item as HTMLElement).dataset
        return [plan ?? project ?? id, { x: Math.round(x), y: Math.round(y) }]
      }),
    ),
  )

const ROWS = '.dash-rows > li:is([data-plan], [data-project])'
const CARDS = '.react-flow__node[data-id]'
const changed = (page: Page) => page.locator('[data-changed]').evaluateAll((all) => all.map((item) => (item as HTMLElement).dataset.plan ?? (item as HTMLElement).dataset.id).sort())

/** Nothing of a movement stays behind. */
async function expectRest(page: Page): Promise<void> {
  await expect(page.locator('[data-changed], [data-moving], [data-live], .dash-leaving')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((one) => (one as CSSAnimation).animationName !== 'rf-progress-spin').length)).toBe(0)
  await expect(page.locator('.progress-steps li > svg, .rf-step-status > svg + svg, .react-flow__edge-path + .react-flow__edge-path')).toHaveCount(0)
}

test('General: a step that finishes draws the line to the next one, and its row is marked', async ({ page }) => {
  const { plan, push, speed } = await open(page, 'General')
  const trail = page.locator('[data-plan="trail"]')
  await speed(0)
  finishStep(plan('trail'), 2)
  await push()
  await expect(trail).toContainText('3 of 7')
  expect(await changed(page)).toEqual(['trail'])
  const line = trail.locator('.progress-steps li').nth(3)
  expect(await line.evaluate((column) => getComputedStyle(column, '::before').backgroundSize)).toBe('0% 100%')
  // The old icons are still there, over the new ones.
  await expect(trail.locator('.progress-steps li > svg')).toHaveCount(2)
  await speed(1)
  await expectRest(page)
  expect(await line.evaluate((column) => getComputedStyle(column, '::before').backgroundSize)).toBe('auto')
})

test('General: rows start at their old places, a new plan fades in, and a deleted one fades out', async ({ page }) => {
  const { payload, plan, push, speed } = await open(page, 'General')
  let before = await places(page, ROWS)
  await speed(0)
  ask(plan('watering'))
  await push()
  expect(await places(page, ROWS)).toEqual(before)
  await speed(1)
  await expectRest(page)
  const after = await places(page, ROWS)
  expect(after['community garden']!.y).toBeLessThan(after['recipe box']!.y)
  expect(before['community garden']!.y).toBeGreaterThan(before['recipe box']!.y)

  await speed(0)
  before = after
  payload.plans.push(newPlan())
  await push()
  const { markers, ...others } = await places(page, ROWS)
  expect(markers).toBeDefined()
  expect(others).toEqual(before)
  expect(await changed(page)).toEqual(['markers'])
  await expect(page.locator('[data-plan="markers"]')).toHaveCSS('opacity', '0')
  await speed(1)
  await expectRest(page)

  await speed(0)
  before = await places(page, ROWS)
  payload.plans.splice(payload.plans.indexOf(plan('photos')), 1)
  await push()
  const { photos, ...kept } = before
  expect(await places(page, ROWS)).toEqual(kept)
  const leaving = page.locator('.dash-leaving')
  await expect(leaving).toContainText('Import recipes from photos')
  expect(Math.round((await leaving.boundingBox())!.y)).toBe(photos!.y)
  expect(await changed(page)).toEqual([])
  await speed(1)
  await expectRest(page)
})

test('General: what the person reads keeps its place when a plan comes in above it', async ({ page }) => {
  const { payload, push } = await open(page, 'General')
  await page.setViewportSize({ width: 1280, height: 500 })
  await page.evaluate(() => window.scrollTo(0, 420))
  await page.waitForTimeout(100)
  const before = (await places(page, ROWS)).party!
  payload.plans.push({ ...newPlan(), project: 'Recipe box' })
  await push()
  await expectRest(page)
  expect((await places(page, ROWS)).party).toEqual(before)
})

test('Detailed: cards, lines, and the zoom start as they were, and only the changed steps are marked', async ({ page }) => {
  const { payload, plan, push, speed } = await open(page, 'Detailed')
  const lines = () => page.locator('.react-flow__edge').evaluateAll((all) => Object.fromEntries(all.map((edge) => [(edge as SVGElement).dataset.id, Math.round(edge.getBoundingClientRect().x)])))
  let before = await places(page, CARDS)
  const linesBefore = await lines()
  await speed(0)
  ask(plan('watering'))
  await push()
  expect(await places(page, CARDS)).toEqual(before)
  expect(await lines()).toEqual(linesBefore)
  expect(await changed(page)).toEqual(['watering/s3', 'watering/s4'])
  await speed(1)
  await expectRest(page)
  expect(await places(page, CARDS)).not.toEqual(before)

  before = await places(page, CARDS)
  await speed(0)
  // Fewer plans need less room, so the opening view comes closer.
  payload.plans.splice(payload.plans.indexOf(plan('photos')), 1)
  await push()
  const now = await places(page, CARDS)
  for (const id of Object.keys(now)) expect(now[id], id).toEqual(before[id])
  await speed(1)
  await expectRest(page)

  payload.plans.push(newPlan())
  await push()
  expect(await changed(page)).toEqual(['markers/s0', 'markers/s1'])
  await expectRest(page)
  await expect(page.locator('.react-flow__edge[data-id^="markers/"]')).toHaveCount(1)
})

test('an open row marks the changed steps in its diagram too', async ({ page }) => {
  const { plan, push } = await open(page, 'General')
  await page.getByRole('button', { name: 'Details for Trail map offline mode' }).click()
  await expect(page.locator('[data-plan="trail"] .rf-step')).toHaveCount(7)
  await page.waitForTimeout(400)
  finishStep(plan('trail'), 2)
  await push()
  expect(await changed(page)).toEqual(['trail', 'trail/s2', 'trail/s3'])
  await expectRest(page)
})

test('a filter, a change of view, and reduced motion show changes at once', async ({ page }) => {
  const { plan, push } = await open(page, 'General')
  await page.getByRole('button', { name: /^Waiting/ }).click()
  await page.getByRole('button', { name: /^All/ }).click()
  expect(await changed(page)).toEqual([])
  await page.getByRole('button', { name: 'Detailed' }).click()
  await expect(page.locator('.progress-canvas .rf-step').first()).toBeVisible()
  expect(await changed(page)).toEqual([])
  await page.getByRole('button', { name: 'General' }).click()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForTimeout(600)
  finishStep(plan('trail'), 2)
  await push()
  await expect(page.locator('[data-plan="trail"]')).toContainText('3 of 7')
  await expectRest(page)
})

for (const [last, scroll] of [[false, 120], [true, 120], [true, 300]] as const) {
  test(`General: a change of order does not scroll the page from ${scroll}${last ? ', also when the last project comes first' : ''}`, async ({ page }) => {
    const { payload, plan, push } = await open(page, 'General')
    if (last) {
      payload.plans = payload.plans.filter((one) => one.project === 'Recipe box' || one.id === 'watering')
      await push()
    }
    await page.setViewportSize({ width: 1280, height: 300 })
    await page.evaluate((top) => window.scrollTo(0, top), scroll)
    await page.waitForTimeout(500)
    expect(await page.evaluate(() => window.scrollY)).toBe(scroll)
    ask(plan('watering'))
    await push()
    await expectRest(page)
    expect(await page.evaluate(() => window.scrollY)).toBe(scroll)
  })
}

for (const [what, gone] of [['a plan', (one: ProgressPlan) => one.id === 'photos'], ['the first project', (one: ProgressPlan) => one.project === 'Recipe box']] as const) {
  test(`General: at the end of the page, rows keep their places when ${what} above them goes away`, async ({ page }) => {
    const { payload, push } = await open(page, 'General')
    await page.setViewportSize({ width: 1280, height: 400 })
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await page.waitForTimeout(100)
    const names = Object.entries(await places(page, ROWS)).filter(([, { y }]) => y > 60)
    payload.plans = payload.plans.filter((one) => !gone(one))
    await push()
    await expectRest(page)
    const now = await places(page, ROWS)
    expect(names.length).toBeGreaterThan(0)
    expect(names.map(([name]) => [name, now[name]])).toEqual(names)
  })
}

for (const what of ['goes away', 'comes in'] as const) {
  test(`General: the page does not scroll when the first project ${what} in sight`, async ({ page }) => {
    const { payload, push } = await open(page, 'General')
    await page.setViewportSize({ width: 1280, height: 500 })
    await page.evaluate(() => window.scrollTo(0, 30))
    await page.waitForTimeout(100)
    if (what === 'comes in') payload.plans.push({ ...newPlan(), project: 'Autumn walks', pendingCount: 1 })
    else payload.plans = payload.plans.filter((one) => one.project !== 'Recipe box')
    const first = Object.keys(await places(page, ROWS))[0]
    await push()
    await expectRest(page)
    expect(Object.keys(await places(page, ROWS))[0]).not.toBe(first)
    expect(await page.evaluate(() => window.scrollY)).toBe(30)
  })
}

test('General: what the person reads keeps its place when a project comes in and goes away above it', async ({ page }) => {
  const { payload, push } = await open(page, 'General')
  await page.setViewportSize({ width: 1280, height: 400 })
  await page.evaluate(() => window.scrollTo(0, 420))
  await page.waitForTimeout(100)
  const before = (await places(page, ROWS)).party!
  const { plans } = payload
  for (const next of [[...plans, { ...newPlan(), project: 'Autumn walks', pendingCount: 1 }], plans]) {
    payload.plans = next
    await push()
    await expectRest(page)
    expect((await places(page, ROWS)).party).toEqual(before)
  }
})

test('General: a press holds a moving row at once, and rows go on when the release is not heard', async ({ page }) => {
  const { plan, push } = await open(page, 'General')
  await page.evaluate(() => {
    const row = document.querySelector<HTMLElement>('[data-plan="watering"]')!
    const drift: number[] = []
    let from = 0
    const frame = () => {
      const [move] = row.getAnimations().filter((one) => (one.effect as KeyframeEffect).pseudoElement === null)
      const { y } = row.getBoundingClientRect()
      if (drift.length === 0 && !(move && Number(move.currentTime) > 100)) return requestAnimationFrame(frame)
      if (drift.length === 0) {
        from = y
        row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, buttons: 1 }))
      }
      drift.push(Math.round(y - from))
      if (drift.length < 6) return requestAnimationFrame(frame)
      Object.assign(window, { drift })
      row.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, buttons: 0 }))
    }
    requestAnimationFrame(frame)
  })
  ask(plan('watering'))
  await push()
  await page.waitForFunction(() => 'drift' in window)
  expect(await page.evaluate(() => (window as unknown as { drift: number[] }).drift)).toEqual([0, 0, 0, 0, 0, 0])
  await expectRest(page)
})

test('General: a click on a row that moves opens it', async ({ page }) => {
  const { plan, push, speed } = await open(page, 'General')
  await speed(0.05)
  ask(plan('watering'))
  await push()
  await page.waitForTimeout(1200)
  // The plan that moves to the top goes over the others.
  const box = (await page.locator('[data-plan="watering"] .progress-steps').boundingBox())!
  await page.mouse.move(box.x + 4, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(300)
  await page.mouse.up()
  await expect(page.locator('[data-plan="watering"] .dash-chevron')).toHaveAttribute('aria-expanded', 'true')
  await speed(1)
  await expectRest(page)
})

test('a read without news lets the movement go on', async ({ page }) => {
  const { payload, plan, push, speed } = await open(page, 'General')
  await speed(0)
  payload.plans.splice(payload.plans.indexOf(plan('photos')), 1)
  await push()
  await expect(page.locator('.dash-leaving')).toHaveCount(1)
  await push()
  await expect(page.locator('.dash-leaving')).toHaveCount(1)
  await speed(1)
  await expectRest(page)
})

test('Detailed: a second change during the movement keeps the lines at their cards, and a zoom button works at once', async ({ page }) => {
  const { payload, plan, push, speed } = await open(page, 'Detailed')
  const gap = () =>
    page.evaluate(() => {
      const card = document.querySelector('[data-id="compost/s0"]')!.getBoundingClientRect()
      const line = document.querySelector('.react-flow__edge[data-id^="compost/"] path')!.getBoundingClientRect()
      return Math.round(line.x - card.right)
    })
  const rest = await gap()
  await speed(0.1)
  ask(plan('watering'))
  await push()
  await page.waitForTimeout(1200)
  finishStep(plan('trail'), 2)
  await push()
  expect(Math.abs((await gap()) - rest)).toBeLessThanOrEqual(3)
  await speed(1)
  await expectRest(page)

  await speed(0)
  payload.plans.splice(payload.plans.indexOf(plan('photos')), 1)
  await push()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  expect(await page.locator('.react-flow__viewport').evaluate((view) => view.getAnimations().length)).toBe(0)
})
