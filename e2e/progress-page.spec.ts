import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import type { ProgressPayload } from '../src/planSteps'
import { startHostedServer, type HostedServer } from './fixtures/hostedServer'
import { progressPayload, progressPlan } from './fixtures/progressPlans'
import { showAllPlans } from '../test/showAllPlans.ts'

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 900 },
]

let server: HostedServer

/** Choose a period in the time filter. */
async function choosePeriod(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: /^Filter: / }).click()
  await page.getByRole('menuitemradio', { name: new RegExp(`^${name}`) }).click()
  await expect(page.getByRole('button', { name: `Filter: ${name}` })).toBeVisible()
}

test.beforeAll(async () => {
  test.setTimeout(240_000)
  server = await startHostedServer('progress-page', 9494, {})
})

test.afterAll(async () => {
  await server?.stop()
})

test.use({ serviceWorkers: 'block' })

const CHANGES = /\/api\/account\/changes/

/** Every plan of the account, as the host answers a device without a copy. */
const changes = (payload: ProgressPayload) => ({ account: 'olive', seq: 1, full: true, agents: [], removed: [], created: [], ...payload })

const headers = () => ({ origin: server.url })

async function signUp(page: Page, all = true): Promise<void> {
  if (all) await showAllPlans(page)
  const response = await page.context().request.post(`${server.url}/api/auth/sign-up/email`, {
    headers: headers(),
    data: { name: 'Olive Owner', email: `olive-${Date.now()}@example.com`, password: 'invented-password-1' },
  })
  expect(response.ok(), await response.text()).toBe(true)
}

/** A signed-in dashboard whose plans are answered here. */
async function open(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size)
  await signUp(page)
  const payload = progressPayload()
  for (const plan of payload.plans) plan.url = `${server.url}/plans/${plan.id}/`
  await page.route(CHANGES, (route) => route.fulfill({ json: changes(payload) }))
  await page.goto(`${server.url}/dashboard`)
  await expect(page.getByRole('link', { name: 'Trail map offline mode' })).toBeVisible()
}

/** The head of a project's section. */
const project = (page: Page, name: string) => page.locator('.dash-group', { hasText: name })
const canvas = (page: Page) => page.locator('.progress-canvas')

async function openCanvas(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Detailed' }).click()
  await expect(canvas(page).locator('.rf-step').first()).toBeVisible()
}

/** Where all the projects together are in the window. */
function content(page: Page): Promise<{ left: number; top: number; right: number; bottom: number }> {
  return page.locator('.progress-frame').evaluateAll((frames) => {
    const boxes = frames.map((frame) => frame.getBoundingClientRect())
    return {
      left: Math.round(Math.min(...boxes.map((box) => box.left))),
      top: Math.round(Math.min(...boxes.map((box) => box.top))),
      right: Math.round(Math.max(...boxes.map((box) => box.right))),
      bottom: Math.round(Math.max(...boxes.map((box) => box.bottom))),
    }
  })
}

/** The place where the content rests once the canvas has stopped moving. */
async function settled(page: Page): ReturnType<typeof content> {
  let last = await content(page)
  // The first look can come before the movement starts.
  await expect(async () => {
    await page.waitForTimeout(150)
    const before = last
    last = await content(page)
    expect(last).toEqual(before)
  }).toPass()
  return last
}

for (const size of SIZES) {
  test(`${size.name}: General shows a line of steps for each plan, by project, and a row opens its diagram`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await open(page, size)
    for (const name of ['Recipe box', 'Trail guide', 'Community garden', 'No project']) await expect(project(page, name)).toBeVisible()

    const trail = page.locator('[data-plan="trail"]')
    await expect(trail.locator('.progress-steps li')).toHaveCount(7)
    await expect(trail.locator('.rf-step')).toHaveCount(0)
    const chevron = page.getByRole('button', { name: 'Details for Trail map offline mode' })
    const box = (await chevron.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    await chevron.click()
    await expect(chevron).toHaveAttribute('aria-expanded', 'true')
    await expect(trail.locator('.rf-step')).toHaveCount(7)
    // The diagram opens on the step at work.
    await expect(trail.locator('.rf-step', { hasText: 'Build the download manager' })).toBeInViewport({ ratio: 0.9 })
    await expect(trail.locator('.rf-step a', { hasText: 'Pick the map tiles' })).toHaveAttribute('href', `${server.url}/plans/trail/#plan-s0`)
    await chevron.click()
    await expect(trail.locator('.rf-step')).toHaveCount(0)

    // A finished plan has no page. Its steps still show.
    await expect(page.getByRole('link', { name: 'Podcast notes template' })).toHaveCount(0)
    await page.getByRole('button', { name: /^Finished/ }).click()
    await expect(page.locator('.dash-row')).toHaveCount(2)
    await page.getByRole('button', { name: /^All/ }).click()

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width)
    expect(errors).toEqual([])
  })

  test(`${size.name}: a closed project and the chosen view stay after a reload`, async ({ page }) => {
    await open(page, size)
    await project(page, 'Trail guide').locator('.dash-group-toggle').click()
    await expect(page.getByRole('link', { name: 'Trail map offline mode' })).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('link', { name: 'Move the pantry list to tags' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Trail map offline mode' })).toHaveCount(0)
    await openCanvas(page)
    await page.reload()
    await expect(page.getByRole('button', { name: 'Detailed' })).toHaveAttribute('aria-pressed', 'true')
    await expect(canvas(page).locator('.rf-step').first()).toBeVisible()
  })

  test(`${size.name}: the view buttons stay at the same position when the view changes`, async ({ page }) => {
    await open(page, size)
    await choosePeriod(page, 'This month')
    const views = page.getByRole('group', { name: 'View', exact: true })
    const period = page.getByRole('button', { name: 'Filter: This month' })
    const general = await views.boundingBox()
    const filter = (await period.boundingBox())!
    // Nothing on the line overlaps, also with the longest name in the filter.
    if (size.name === 'phone') expect(filter.x + filter.width).toBeLessThanOrEqual((await page.getByRole('button', { name: 'Search plans' }).boundingBox())!.x)
    await openCanvas(page)
    expect(await views.boundingBox()).toEqual(general)
    expect(await period.boundingBox()).toEqual(filter)
    const projects = (await page.locator('.progress-projects').boundingBox())!
    // The projects are beside the buttons on a computer, and under them on a phone.
    if (size.name === 'desktop') expect(projects.x + projects.width).toBeLessThanOrEqual(filter.x)
    else expect(projects.y).toBeGreaterThanOrEqual(general!.y + general!.height)
    await page.getByRole('button', { name: 'General' }).click()
    await expect(page.locator('.dash-row').first()).toBeVisible()
    expect(await views.boundingBox()).toEqual(general)
  })

  test(`${size.name}: the Detailed canvas ends where its content ends`, async ({ page }) => {
    await open(page, size)
    await openCanvas(page)
    await expect(page.locator('.progress-frame')).toHaveCount(4)
    await expect(page.locator('.progress-canvas .rf-step')).toHaveCount(33)
    for (let count = 0; count < 4; count += 1) {
      const before = await settled(page)
      await page.getByRole('button', { name: 'Zoom in' }).click()
      await expect.poll(async () => (await content(page)).right - (await content(page)).left).toBeGreaterThan(before.right - before.left)
    }
    await settled(page)
    const drag = async (dx: number, dy: number) => {
      const middle = { x: size.width / 2, y: size.height / 2 }
      for (let count = 0; count < 12; count += 1) {
        await page.mouse.move(middle.x - dx / 2, middle.y - dy / 2)
        await page.mouse.down()
        await page.mouse.move(middle.x + dx / 2, middle.y + dy / 2, { steps: 4 })
        await page.mouse.up()
      }
    }
    await drag(300, 400)
    const start = await settled(page)
    expect(start.left).toBe(16)
    expect(start.top).toBeGreaterThan(100)
    expect(start.top).toBeLessThan(200)
    await drag(-300, -400)
    const end = await settled(page)
    expect(end.right).toBe(size.width - 16)
    expect(end.bottom).toBe(size.height - 80)

    await page.getByRole('button', { name: 'Show all plans' }).click()
    const all = await settled(page)
    expect(all.left).toBeGreaterThanOrEqual(16)
    expect(all.right).toBeLessThanOrEqual(size.width - 16)
    expect(all.bottom).toBeLessThanOrEqual(size.height - 80)

    await page.getByRole('navigation', { name: 'Projects' }).getByRole('button', { name: 'Trail guide' }).click()
    await settled(page)
    // Its name is in sight, under the buttons. On a phone the frame is wider than the window.
    const heading = (await page.locator('.progress-frame', { hasText: 'Trail guide' }).getByRole('heading').boundingBox())!
    expect(heading.x).toBeGreaterThanOrEqual(16)
    expect(heading.x).toBeLessThan(size.width / 2)
    expect(heading.y).toBeGreaterThan(160)
    expect(heading.y).toBeLessThan(size.height - 200)
  })
}

test('steps side by side keep the line between columns off their icons, and many of them end in a number', async ({ page }) => {
  await signUp(page)
  const names = Array.from({ length: 6 }, (_, index): [string, string, 'pending' | 'failed'] => [`Part ${index + 1}`, 'Phase', index === 5 ? 'failed' : 'pending'])
  const plan = progressPlan('wide', 'Six parts at once', null, 0, [['Start', 'Phase', 'done'], ...names, ['End', 'Phase', 'pending']], {
    links: names.flatMap((_, index): Array<[number, number]> => [[0, index + 1], [index + 1, 7]]),
  })
  await page.route(CHANGES, (route) => route.fulfill({ json: changes({ measuring: 0, plans: [plan] }) }))
  for (const size of SIZES) {
    await page.setViewportSize(size)
    await page.goto(`${server.url}/dashboard`)
    const columns = page.locator('.progress-steps li')
    await expect(columns).toHaveCount(3)
    await expect(columns.nth(1).locator('.progress-step')).toHaveCount(3)
    await expect(columns.nth(1).locator('.progress-step-more')).toContainText('+3')
    // The step that stopped is the last of them, and still shows.
    await expect(columns.nth(1).locator('.progress-step[data-status="failed"]')).toHaveCount(1)
    const crossed = await columns.evaluateAll((items) => {
      const icons = items.flatMap((item) => [...item.querySelectorAll('.progress-step > svg, .progress-step-more')].map((icon) => icon.getBoundingClientRect()))
      return items.slice(1).filter((item) => {
        const line = getComputedStyle(item, '::before')
        const right = item.getBoundingClientRect().right - parseFloat(line.right)
        const left = right - parseFloat(line.width)
        return parseFloat(line.width) < 4 || icons.some((icon) => icon.left < right && icon.right > left)
      }).length
    })
    expect(crossed).toBe(0)
  }
})

test('while plans are measured the page reads soon again, and a failed read ends that', async ({ page }) => {
  await signUp(page)
  let reads = 0
  await page.route(CHANGES, (route) => {
    reads += 1
    return reads <= 2 ? route.fulfill({ json: changes({ ...progressPayload(), measuring: 30 - reads * 10 }) }) : route.fulfill({ status: 500, body: 'no' })
  })
  await page.goto(`${server.url}/dashboard`)
  await page.mouse.move(200, 200)
  await expect(page.getByText('Could not refresh. These plans may be out of date.')).toBeVisible({ timeout: 20_000 })
  const failed = reads
  await page.waitForTimeout(4000)
  expect(reads).toBe(failed)
})

test('the keyboard moves the canvas to the plan or step it reaches', async ({ page }) => {
  await open(page, SIZES[0]!)
  await openCanvas(page)
  const last = canvas(page).getByRole('link', { name: 'Plan the closing party' })
  await expect(last).not.toBeInViewport()
  await page.getByRole('navigation', { name: 'Projects' }).getByRole('button').last().focus()
  for (let count = 0; count < 60 && !(await last.evaluate((link) => link === document.activeElement)); count += 1) await page.keyboard.press('Tab')
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport({ ratio: 0.99 })
  // The canvas moved, and nothing around it scrolled.
  expect(await page.evaluate(() => [document.querySelector('.react-flow')!.scrollTop, document.querySelector('.react-flow')!.scrollLeft, window.scrollY])).toEqual([0, 0, 0])
})

test('a real hosted plan shows its steps, an answer changes them, and a step opens the plan there', async ({ page }) => {
  await page.setViewportSize(SIZES[1]!)
  await signUp(page)
  const markdown = await readFile('examples/rate-limit.plan.md', 'utf8')
  const created = await page.context().request.post(`${server.url}/api/plans`, { headers: headers(), data: { title: 'Rate limiting rollout', markdown } })
  expect(created.ok(), await created.text()).toBe(true)
  const { id, token } = ((await created.json()) as { plan: { id: string; token: string } }).plan

  type Row = { id: string; mode: string; outcome: string | null }
  const reads: Array<{ url: string; plans: number; row?: Row }> = []
  page.on('response', async (response) => {
    if (!CHANGES.test(response.url())) return
    // A page that is left takes the answer with it.
    const body = (await response.json().catch(() => null)) as { plans: Row[] } | null
    if (body) reads.push({ url: response.url(), plans: body.plans.length, row: body.plans[0] })
  })
  await page.goto(`${server.url}/dashboard`)
  const row = page.locator('.dash-row')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('1 of 9')
  await expect(row.locator('[data-status="asks"]')).toHaveCount(4)

  const answered = await page.context().request.post(`${server.url}/plans/${id}/api/interactions/fail-mode`, {
    headers: headers(),
    data: { kind: 'choice', id: 'fail-mode', optionId: 'open', label: 'Fail open' },
  })
  expect(answered.ok(), await answered.text()).toBe(true)
  // The host tells the page, and the device asks only for what changed.
  await expect(row).toContainText('2 of 9')
  await expect(row.locator('[data-status="asks"]')).toHaveCount(3)
  expect(reads.filter((read) => /after=\d+/.test(read.url) && read.plans === 1)).toHaveLength(1)

  // A read with nothing new brings no plan, and the row stays.
  const before = reads.length
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect.poll(() => reads.length).toBeGreaterThan(before)
  expect(reads.at(-1)?.plans).toBe(0)
  await expect(row).toContainText('2 of 9')

  // The page opens again from its copy, by its old address too, and a period needs no read of its own.
  const refreshed = reads.length
  await page.goto(`${server.url}/progress`)
  await expect(page).toHaveURL(`${server.url}/dashboard`)
  await expect(page.getByRole('link', { name: 'Rate limiting rollout' })).toBeVisible()
  await expect.poll(() => reads.length).toBeGreaterThan(refreshed)
  // The page reads once when it opens and once when its live connection does.
  let opened = -1
  await expect(async () => {
    const before = opened
    opened = reads.length
    expect(opened).toBe(before)
  }).toPass({ intervals: [1200] })
  await choosePeriod(page, 'This month')
  await page.getByRole('button', { name: 'Activity numbers' }).click()
  await expect(page.locator('#dash-activity .status')).toContainText('This month')
  expect(reads.length).toBe(opened)

  // The agent asks for a review, and the person approves. Both reach the open list.
  const post = async (path: string, data: unknown, extra: Record<string, string> = {}) => {
    const response = await page.context().request.post(`${server.url}/plans/${id}${path}`, { headers: { ...headers(), ...extra }, data })
    expect(response.ok(), await response.text()).toBe(true)
  }
  const lastChange = () => reads.findLast((read) => read.row)?.row
  await post('/api/mode', { mode: 'review' }, { authorization: `Bearer ${token}` })
  await expect.poll(lastChange).toMatchObject({ id, mode: 'review', outcome: null })
  await post('/api/review', { decision: 'approve' })
  await expect.poll(lastChange).toMatchObject({ id, mode: 'watch', outcome: 'approve' })

  // A plan saved before steps were is measured when the page is read.
  await server.sql(`UPDATE plans SET meta = json_remove(meta, '$.steps') WHERE id = '${id}'`)
  await page.goto(`${server.url}/dashboard`)
  await expect(row).toContainText('2 of 9')
  await expect(row.locator('[data-status="asks"]')).toHaveCount(3)

  await row.getByRole('button', { name: /^Details for/ }).click()
  await row.locator('.rf-step', { hasText: 'Ship dashboards and alerts' }).click()
  await expect(page).toHaveURL(new RegExp(`/plans/${id}/?#plan-observe$`))
  await expect(page.getByRole('heading', { name: 'Ship dashboards and alerts' }).first()).toBeInViewport()
})

test('the view and status buttons are icons with their names in tooltips', async ({ page }) => {
  await open(page, SIZES[1]!)
  const views = page.getByRole('group', { name: 'View', exact: true })
  await expect(views).toHaveText('')
  await expect(page.locator('.dash-tabs')).toHaveText(/^[\d\s]+$/)
  for (const name of ['General', 'Detailed', 'All', 'Waiting', 'Working', 'Finished']) {
    await page.locator('.dash-bar').getByRole('button', { name: new RegExp(`^${name}`) }).hover()
    await expect(page.locator('.plan-tooltip', { hasText: name })).toBeVisible()
  }
})

test('the views zoom into each other, a quick second click wins, and reduced motion changes at once', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await open(page, SIZES[1]!)
  /** Clicks the buttons in one go, and says what moves once the last change starts. */
  const press = (...names: string[]) =>
    page.evaluate(async (labels) => {
      const start = document.startViewTransition.bind(document)
      let last: ViewTransition | undefined
      document.startViewTransition = (update) => (last = start(update))
      for (const label of labels) document.querySelector<HTMLElement>(`.progress-views [aria-label="${label}"]`)!.click()
      document.startViewTransition = start
      await last?.ready
      const moves = document.getAnimations().flatMap((move) => (move instanceof CSSAnimation ? [move.animationName] : []))
      await last?.finished
      return { moves: moves.filter((name) => name.startsWith('dashboard-zoom')).sort(), zoom: document.documentElement.dataset.zoom ?? null }
    }, names)
  const zoomed = { moves: ['dashboard-zoom-in', 'dashboard-zoom-out'], zoom: null }

  expect(await press('Detailed')).toEqual(zoomed)
  await expect(canvas(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Detailed' })).toBeFocused()
  expect(await press('General')).toEqual(zoomed)
  await expect(page.locator('.dash-row').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'General' })).toBeFocused()

  expect((await press('Detailed', 'General')).zoom).toBeNull()
  await expect(page.getByRole('button', { name: 'General' })).toHaveAttribute('aria-pressed', 'true')
  expect((await press('Detailed', 'General', 'Detailed')).zoom).toBeNull()
  await expect(canvas(page)).toBeVisible()

  // A real click while the pictures move is not lost.
  const boxes = await Promise.all(['General', 'Detailed'].map((name) => page.getByRole('button', { name }).boundingBox()))
  const [general, detailed] = boxes.map((box) => ({ x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 }))
  await page.mouse.click(general!.x, general!.y)
  await page.waitForFunction(() => document.getAnimations().some((move) => move instanceof CSSAnimation && move.animationName === 'dashboard-zoom-in'))
  await page.mouse.click(detailed!.x, detailed!.y)
  await expect(page.getByRole('button', { name: 'Detailed' })).toHaveAttribute('aria-pressed', 'true')
  await expect(canvas(page)).toBeVisible()
  await expect(page.locator('html[data-zoom]')).toHaveCount(0)

  // So is one on the search field, on a row, or on a link with Control held.
  const pressDuringZoom = async (target: Locator, position?: { x: number; y: number }) => {
    const at = (await target.boundingBox())!
    await page.mouse.click(detailed!.x, detailed!.y)
    await expect(canvas(page)).toBeVisible()
    await expect(page.locator('html[data-zoom]')).toHaveCount(0)
    await page.mouse.click(general!.x, general!.y)
    await page.waitForFunction(() => document.getAnimations().some((move) => move instanceof CSSAnimation && move.animationName === 'dashboard-zoom-in'))
    await page.mouse.click(at.x + (position?.x ?? at.width / 2), at.y + (position?.y ?? at.height / 2))
  }
  await page.mouse.click(general!.x, general!.y)
  await expect(page.locator('.dash-row').first()).toBeVisible()
  const search = page.getByRole('searchbox')
  await pressDuringZoom(search)
  await expect(search).toBeFocused()
  const row = page.locator('[data-plan="pantry"]')
  await pressDuringZoom(row, { x: 60, y: (await row.boundingBox())!.height - 4 })
  await expect(row.locator('[aria-expanded="true"]')).toHaveCount(1)
  const opened = page.context().waitForEvent('page')
  await page.keyboard.down('Control')
  await pressDuringZoom(page.getByRole('link', { name: 'Move the pantry list to tags' }), { x: 20, y: 8 })
  await page.keyboard.up('Control')
  await (await opened).close()
  await expect(page).toHaveURL(`${server.url}/dashboard`)
  await page.mouse.click(detailed!.x, detailed!.y)
  await expect(canvas(page)).toBeVisible()
  await expect(page.locator('html[data-zoom]')).toHaveCount(0)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  expect(await press('General')).toEqual({ moves: [], zoom: null })
  await expect(page.locator('.dash-row').first()).toBeVisible()
  expect(errors).toEqual([])
})

test('canvas code that does not arrive is a message on the page, and no error of its own', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route(/\/assets\/diagrams/, (route) => route.abort())
  for (const reducedMotion of ['reduce', 'no-preference'] as const) {
    await page.emulateMedia({ reducedMotion })
    await open(page, SIZES[1]!)
    await page.getByRole('button', { name: 'Detailed' }).click()
    await expect(page.getByText('Could not load the diagram.')).toBeVisible()
    await page.getByRole('button', { name: 'General' }).click()
  }
  expect(errors).toEqual([])
})

test('a scroll bar that takes room does not move the view buttons', async ({ playwright }) => {
  // Playwright hides scroll bars in a headless browser.
  const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] })
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' })
    await open(page, SIZES[1]!)
    expect(await page.evaluate(() => innerWidth - document.documentElement.clientWidth)).toBeGreaterThan(0)
    const views = page.getByRole('group', { name: 'View', exact: true })
    const general = await views.boundingBox()
    await openCanvas(page)
    expect(await views.boundingBox()).toEqual(general)
  } finally {
    await browser.close()
  }
})

test('on the narrowest phone the title bar keeps one line, and the view buttons stay in place', async ({ page }) => {
  await open(page, { width: 320, height: 640 })
  expect((await page.locator('.titlebar').boundingBox())!.height).toBeLessThan(64)
  const views = page.getByRole('group', { name: 'View', exact: true })
  const general = await views.boundingBox()
  const filter = (await page.getByRole('button', { name: 'Filter: All' }).boundingBox())!
  expect(filter.x + filter.width).toBeLessThanOrEqual((await page.getByRole('button', { name: 'Search plans' }).boundingBox())!.x)
  await openCanvas(page)
  expect(await views.boundingBox()).toEqual(general)
  await page.getByRole('button', { name: 'General' }).click()
  await expect(page.locator('.dash-row').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('the time filter is the same in both views, the tabs, and the numbers, and stays after a reload', async ({ page }) => {
  // A Wednesday, so that today, this week, and this month differ.
  const now = new Date(2026, 5, 17, 12)
  await page.clock.setFixedTime(now)
  await page.setViewportSize(SIZES[1]!)
  await signUp(page)
  const steps: Parameters<typeof progressPlan>[4] = [['Draft', 'Phase', 'done'], ['Publish', 'Phase', 'pending']]
  const used = (id: string, title: string, project: string, date: Date, extra: Parameters<typeof progressPlan>[5] = {}) => {
    const at = date.getTime()
    return progressPlan(id, title, project, 0, steps, { startedAt: at - 3_600_000, heartbeatAt: at, agentSeenAt: at, lastActiveAt: at, ...extra })
  }
  const monday = new Date(2026, 5, 15, 9)
  const plans = [
    used('today', 'Trail map', 'Trail guide', new Date(2026, 5, 17, 9)),
    used('week', 'Podcast notes', 'Trail guide', monday, { status: 'executed', endedAt: monday.getTime() }),
    used('month', 'Pantry list', 'Recipe box', new Date(2026, 5, 3)),
    // Waits for an answer, and is still out of every period: the filter is exact.
    used('old', 'Compost bay', 'Garden', new Date(2026, 4, 25), { pendingCount: 1 }),
  ]
  await page.route(CHANGES, (route) => route.fulfill({ json: changes({ measuring: 0, plans }) }))
  await page.goto(`${server.url}/dashboard`)
  const rows = page.locator('.dash-row')
  const tab = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(rows).toHaveCount(4)
  await expect(tab('Waiting 1')).toBeVisible()

  await page.getByRole('button', { name: 'Filter: All' }).click()
  await expect(page.getByRole('menuitemradio')).toHaveText([/^All4/, /^Today1/, /^This week2/, /^This month3/])
  await page.keyboard.press('Escape')

  await choosePeriod(page, 'This week')
  await expect(rows).toHaveCount(2)
  await expect(tab('All 2')).toBeVisible()
  await expect(tab('Waiting 0')).toBeVisible()
  await expect(tab('Finished 1')).toBeVisible()
  await page.getByRole('button', { name: 'Activity numbers' }).click()
  await expect(page.locator('#dash-activity .status')).toContainText('This week')
  await expect(page.locator('#dash-activity .dash-facts')).toContainText('Plans used2')
  await page.keyboard.press('Escape')

  await openCanvas(page)
  await expect(page.locator('.progress-board-plan')).toHaveCount(2)
  await choosePeriod(page, 'This month')
  await expect(page.locator('.progress-board-plan')).toHaveCount(3)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Filter: This month' })).toBeVisible()
  await expect(page.locator('.progress-board-plan')).toHaveCount(3)

  // Without a plan in the period, Detailed stays and says so.
  await page.clock.setFixedTime(new Date(2026, 5, 18, 12))
  await choosePeriod(page, 'Today')
  await expect(page.getByText('No plans used today.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Detailed' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Show all plans' }).last().click()
  await expect(page.locator('.progress-board-plan')).toHaveCount(4)
  await expect(page.getByRole('button', { name: 'Filter: All' })).toBeFocused()
})

for (const size of [...SIZES, { name: 'narrow phone', width: 320, height: 640 }, { name: 'small phone', width: 360, height: 640 }, { name: 'tablet', width: 768, height: 900 }]) {
  test(`${size.name}: the filter shows the chosen projects in both views, the tabs, and the numbers`, async ({ page }) => {
    const now = new Date(2026, 5, 17, 12)
    await page.clock.setFixedTime(now)
    await page.setViewportSize(size)
    await signUp(page)
    const steps: Parameters<typeof progressPlan>[4] = [['Draft', 'Phase', 'done'], ['Publish', 'Phase', 'pending']]
    const used = (id: string, title: string, project: string | null, date: Date, extra: Parameters<typeof progressPlan>[5] = {}) => {
      const at = date.getTime()
      return progressPlan(id, title, project, 0, steps, { startedAt: at - 3_600_000, heartbeatAt: at, agentSeenAt: at, lastActiveAt: at, ...extra })
    }
    const today = new Date(2026, 5, 17, 9)
    const plans = [
      used('trail', 'Trail map', 'Trail guide', today),
      used('trail-old', 'Podcast notes', 'Trail guide', new Date(2026, 5, 3)),
      used('pantry', 'Pantry list', 'Recipe box', today, { pendingCount: 1 }),
      used('loose', 'Compost bay', null, today),
    ]
    await page.route(CHANGES, (route) => route.fulfill({ json: changes({ measuring: 0, plans }) }))
    await page.goto(`${server.url}/dashboard`)
    const rows = page.locator('.dash-row')
    const filter = page.getByRole('button', { name: /^Filter: / })
    const choice = (name: string) => page.getByRole('menuitemcheckbox', { name: new RegExp(`^${name}`) })
    await expect(rows).toHaveCount(4)

    await filter.click()
    await expect(page.getByRole('menuitemcheckbox')).toHaveText([/^All projects$/, /^Recipe box1/, /^Trail guide2/, /^No project1/])
    await expect(choice('All projects')).toBeChecked()
    // The menu stays open and in place while more than one is chosen.
    await choice('Trail guide').click()
    await expect(choice('Trail guide')).toBeChecked()
    await expect(choice('All projects')).not.toBeChecked()
    await expect(rows).toHaveCount(2)
    await choice('No project').click()
    await expect(rows).toHaveCount(3)
    await expect(page.getByRole('menuitemradio')).toHaveText([/^All3/, /^Today2/, /^This week2/, /^This month3/])
    const menu = (await page.getByRole('menu').boundingBox())!
    expect(menu.x).toBeGreaterThanOrEqual(0)
    expect(menu.x + menu.width).toBeLessThanOrEqual(size.width)
    await choice('No project').click()
    await page.keyboard.press('Escape')
    await expect(filter).toHaveAccessibleName('Filter: All, Trail guide')
    await expect(page.getByRole('button', { name: 'All 2', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Waiting 0', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Activity numbers' }).click()
    await expect(page.locator('#dash-activity .status')).toContainText('Trail guide')
    await expect(page.locator('#dash-activity .dash-facts')).toContainText('Plans used2')
    await page.keyboard.press('Escape')

    // With the longest period, nothing on the line overlaps, and the button is at the same place in both views.
    await filter.click()
    await page.getByRole('menuitemradio', { name: /^This month/ }).click()
    const general = (await filter.boundingBox())!
    if (size.name.endsWith('phone')) expect(general.x + general.width).toBeLessThanOrEqual((await page.getByRole('button', { name: 'Search plans' }).boundingBox())!.x)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(size.width)
    const views = page.getByRole('group', { name: 'View', exact: true })
    const toggle = (await views.boundingBox())!
    // The name of a project does not push the buttons to another line.
    expect(Math.abs(general.y - toggle.y)).toBeLessThan(2)
    await openCanvas(page)
    expect(await filter.boundingBox()).toEqual(general)
    expect(await views.boundingBox()).toEqual(toggle)
    await expect(page.locator('.progress-board-plan')).toHaveCount(2)

    // The device keeps it. Period and projects both apply, and one button clears them.
    await page.reload()
    await expect(filter).toHaveAccessibleName('Filter: This month, Trail guide')
    await expect(page.locator('.progress-board-plan')).toHaveCount(2)
    await page.clock.setFixedTime(new Date(2026, 5, 18, 12))
    await filter.click()
    await page.getByRole('menuitemradio', { name: /^Today/ }).click()
    await expect(page.getByText('No plans used today in “Trail guide”.')).toBeVisible()
    await page.getByRole('button', { name: 'Show all plans' }).last().click()
    await expect(page.locator('.progress-board-plan')).toHaveCount(4)
    await expect(filter).toHaveAccessibleName('Filter: All')
  })
}

test('a chosen project that is gone does not come back and hide plans', async ({ page }) => {
  await signUp(page)
  const steps: Parameters<typeof progressPlan>[4] = [['Draft', 'Phase', 'pending']]
  const plans = [progressPlan('pantry', 'Pantry list', 'Recipe box', 1, steps), progressPlan('loose', 'Compost bay', null, 2, steps)]
  await page.route(CHANGES, (route) => route.fulfill({ json: changes({ measuring: 0, plans }) }))
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('living-plan-progress') || '{}').projects)
  await page.goto(`${server.url}/dashboard`)
  await page.evaluate(() => localStorage.setItem('living-plan-progress', JSON.stringify({ period: 'all', projects: ['trail guide'] })))
  await page.reload()
  await expect(page.locator('.dash-row')).toHaveCount(2)
  await expect.poll(saved).toEqual([])
  plans.push(progressPlan('trail', 'Trail map', 'Trail guide', 1, steps))
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.locator('.dash-row')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Filter: All', exact: true })).toBeVisible()

  // The choice another tab saved stays when this one drops its own.
  await page.getByRole('button', { name: /^Filter: / }).click()
  await page.getByRole('menuitemcheckbox', { name: /^Trail guide/ }).click()
  await page.keyboard.press('Escape')
  await expect.poll(saved).toEqual(['trail guide'])
  await page.evaluate(() => localStorage.setItem('living-plan-progress', JSON.stringify({ period: 'all', projects: ['recipe box'] })))
  plans.pop()
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.locator('.dash-row')).toHaveCount(2)
  expect(await saved()).toEqual(['recipe box'])
})

test('the filter starts at Today, and a chosen period stays, All too', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 17, 12))
  await signUp(page, false)
  const steps: Parameters<typeof progressPlan>[4] = [['Draft', 'Phase', 'pending']]
  const used = (id: string, title: string, date: Date) => {
    const at = date.getTime()
    return progressPlan(id, title, 'Garden', 0, steps, { startedAt: at, heartbeatAt: at, agentSeenAt: at, lastActiveAt: at })
  }
  const plans = [used('today', 'Trail map', new Date(2026, 5, 17, 9)), used('month', 'Pantry list', new Date(2026, 5, 3)), used('old', 'Compost bay', new Date(2026, 4, 25))]
  await page.route(CHANGES, (route) => route.fulfill({ json: changes({ measuring: 0, plans }) }))
  const starts = async (saved: object | null, name: string, count: number) => {
    await page.evaluate((value) => (value ? localStorage.setItem('living-plan-progress', JSON.stringify(value)) : localStorage.removeItem('living-plan-progress')), saved)
    await page.reload()
    await expect(page.getByRole('button', { name: `Filter: ${name}`, exact: true })).toBeVisible()
    await expect(page.locator('.dash-row')).toHaveCount(count)
  }
  await page.goto(`${server.url}/dashboard`)
  await starts(null, 'Today', 1)
  // Another choice does not choose a period.
  await openCanvas(page)
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('living-plan-progress')!))).toEqual({ view: 'detailed' })
  // Older versions saved All with every choice.
  await starts({ view: 'general', range: 'all', projects: [] }, 'Today', 1)
  await starts({ view: 'general', range: 'month' }, 'This month', 2)
  await choosePeriod(page, 'All')
  await expect(page.locator('.dash-row')).toHaveCount(3)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Filter: All', exact: true })).toBeVisible()
  await expect(page.locator('.dash-row')).toHaveCount(3)
})
