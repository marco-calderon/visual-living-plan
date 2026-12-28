import { expect, test, type Page } from '@playwright/test'
import { checkRowClicks, checkRowMotion, checkUpdateMidway, chevron, expanded, rowPart, rowsStill, type RowPlans } from '../test/planRowChecks.ts'
import {
  checkDrag,
  checkDragScroll,
  checkGroupSwitch,
  checkManageList,
  checkMove,
  checkNewProject,
  checkPressDuringRefresh,
  checkSectionMenu,
  checkSections,
  checkSelection,
  checkSwipe,
  checkSwipeScrolls,
  ProjectAnswers,
  projectPlans,
  type ProjectHost,
} from '../test/projectGroupChecks.ts'
import { startHostedServer, type HostedServer } from './fixtures/hostedServer'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const LONG_TITLE =
  "Plan the neighborhood library's summer reading challenge, from sign-up sheets and reminders to the prize draw and the closing party, with volunteers"
const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 900 },
]

type Row = Record<string, unknown> & { id: string }

function row(id: string, title: string, ago: number, extra: Record<string, unknown> = {}): Row {
  const now = Date.now()
  return {
    id,
    title,
    mode: 'watch',
    status: 'running',
    url: `${server.url}/plans/${id}`,
    historyUrl: `${server.url}/plans/${id}/versions`,
    startedAt: now - ago - DAY,
    heartbeatAt: now - ago,
    agentSeenAt: now - ago,
    durationMs: ago + DAY,
    phaseTotal: 0,
    phaseDone: 0,
    ...extra,
  }
}

const plans = () => [
  row('library', LONG_TITLE, 2 * DAY, { phaseTotal: 6, interactionTotal: 3, interactionDone: 1 }),
  row('trail', 'Trail map offline mode', HOUR, { agentConnected: true, phaseDone: 2, phaseTotal: 4 }),
  row('bike', 'Bike repair log import', 5 * DAY, { phaseDone: 3, phaseTotal: 7 }),
  row('podcast', 'Podcast notes template', DAY, { status: 'executed', endedAt: Date.now() - DAY, phaseDone: 4, phaseTotal: 4, outcome: 'approve' }),
]

let server: HostedServer

test.beforeAll(async () => {
  test.setTimeout(240_000)
  server = await startHostedServer('dashboard-rows', 9497, {})
})

test.afterAll(async () => {
  await server?.stop()
})

/** A signed-in dashboard whose plan list is answered here. */
async function open(page: Page, size: { name: string; width: number; height: number }, rows: Row[] = plans(), ready = 'library'): Promise<ProjectHost & { rows: Row[]; reads: () => number }> {
  const projects = new ProjectAnswers(rows)
  let reads = 0
  await page.setViewportSize(size)
  const response = await page.context().request.post(`${server.url}/api/auth/sign-up/email`, {
    headers: { origin: server.url },
    data: { name: 'Olive Owner', email: `olive-${Date.now()}@example.com`, password: 'invented-password-1' },
  })
  expect(response.ok(), await response.text()).toBe(true)
  await page.route('**/api/account/dashboard?*', (route) => {
    reads += 1
    const now = Date.now()
    const summary = { period: 'day', label: 'Today', from: now - HOUR, to: now, plans: 4, started: 1, running: 3, active: 1, questions: 2, durationMs: HOUR }
    return route.fulfill({ json: { summary, plans: rows, projects: projects.list().projects } })
  })
  await page.route(/\/api\/account\/projects(\/plans)?$/, (route) => {
    return route.fulfill(projects.answer(route.request().method(), new URL(route.request().url()).pathname, route.request().postDataJSON()))
  })
  await page.goto(`${server.url}/dashboard`)
  await chevron(page, ready).waitFor()
  // The page answers clicks once React has it, and its first rows have risen in.
  await expect(page.locator('.dash-list')).toHaveAttribute('data-shift', 'quiet')
  return { page, server: projects, rows, reads: () => reads }
}

const rowPlans = (): RowPlans => ({
  short: { id: 'bike', url: `${server.url}/plans/bike` },
  long: 'library',
  next: 'trail',
  finished: 'podcast',
})

test.use({ serviceWorkers: 'block' })

for (const size of SIZES) {
  test(`${size.name}: the title opens the plan, and a click anywhere else expands or collapses the row`, async ({ page }) => {
    test.setTimeout(90_000)
    await open(page, size)
    await checkRowClicks(page, rowPlans(), size.name === 'phone')
  })

  test(`${size.name}: a row grows and shrinks smoothly, and the rows below move with it`, async ({ page }) => {
    await open(page, size)
    await checkRowMotion(page, rowPlans())
  })

  test(`${size.name}: a refresh while a row moves waits for it`, async ({ page }) => {
    const { rows, reads } = await open(page, size)
    await checkUpdateMidway(
      page,
      'bike',
      'podcast',
      async () => {
        const bike = rows.find((entry) => entry.id === 'bike')!
        Object.assign(bike, { phaseDone: 4, agentConnected: true, heartbeatAt: Date.now() })
        const before = reads()
        await page.getByRole('button', { name: 'Refresh' }).dispatchEvent('click')
        await expect.poll(reads).toBeGreaterThan(before)
      },
      '4 of 7 phases',
    )
  })

  test(`${size.name}: the Versions menu opens and closes without moving the row`, async ({ page }) => {
    await open(page, size)
    await chevron(page, 'bike').click()
    await rowsStill(page)
    const versions = rowPart(page, 'bike', '[aria-label="Versions"]')
    await versions.click()
    await expect(page.getByRole('menu')).toBeVisible()
    await rowPart(page, 'bike', '.dash-ring').click({ force: true })
    await expect(page.getByRole('menu')).toBeHidden()
    expect(await expanded(page, 'bike')).toBe(true)
    await versions.click()
    await expect(page.getByRole('menu')).toBeVisible()
    await versions.click({ force: true })
    await expect(page.getByRole('menu')).toBeHidden()
    expect(await expanded(page, 'bike')).toBe(true)
    // The next click is an ordinary one.
    await rowPart(page, 'bike', '.dash-ring').click()
    await rowsStill(page)
    expect(await expanded(page, 'bike')).toBe(false)
  })

  for (const [what, check] of [
    ['plans are grouped by project, and collapsed sections stay collapsed', checkSections],
    ['the Group by project switch gives the flat list back', checkGroupSwitch],
    ['a plan moves to another project', checkMove],
    ['the list of projects renames, merges, and removes', checkManageList],
    ['a section has a menu to rename and remove its project', checkSectionMenu],
    ['a plan is dragged to another section', checkDrag],
    ['a dragged plan scrolls the page at its edges', checkDragScroll],
    ['a refresh during a press waits for it', checkPressDuringRefresh],
    ['several plans are selected and move together', checkSelection],
    ['a project is created before a plan uses it', checkNewProject],
    ...(size.name === 'phone'
      ? ([
          ['a swipe down closes a drawer', checkSwipe],
          ['a swipe over the plans scrolls the page', checkSwipeScrolls],
        ] as const)
      : []),
  ] as const) {
    test(`${size.name}: ${what}`, async ({ page }) => {
      await check(await open(page, size, projectPlans(row), 'recipe'))
    })
  }
}
