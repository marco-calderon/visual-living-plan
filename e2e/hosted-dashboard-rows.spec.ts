import { expect, test, type Page } from '@playwright/test'
import { checkDelete } from '../test/deletePlanChecks.ts'
import { chain, checkRowClicks, checkRowMotion, checkUpdateMidway, chevron, diagramsReady, expanded, rowPart, rowsStill, type RowPlans } from '../test/planRowChecks.ts'
import {
  checkDrag,
  checkDragScroll,
  checkDropMotion,
  checkDropTwice,
  checkGroupSwitch,
  checkManageList,
  checkMove,
  checkLookButton,
  checkLookDialog,
  checkLookOrder,
  checkNewProject,
  checkPressDuringRefresh,
  checkSectionMenu,
  checkSectionMotion,
  checkSections,
  checkSelection,
  checkShape,
  checkSwipe,
  checkSwipeScrolls,
  dialogStill,
  ProjectAnswers,
  projectPlans,
  swipeDown,
  type ProjectHost,
} from '../test/projectGroupChecks.ts'
import { startHostedServer, type HostedServer } from './fixtures/hostedServer'
import { showAllPlans } from '../test/showAllPlans.ts'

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
    directory: `/plans/${id}/`,
    url: `${server.url}/plans/${id}`,
    historyUrl: `${server.url}/plans/${id}/versions`,
    startedAt: now - ago - DAY,
    heartbeatAt: now - ago,
    agentSeenAt: now - ago,
    durationMs: ago + DAY,
    phaseTotal: 0,
    phaseDone: 0,
    steps: chain(Number(extra.phaseTotal ?? 0), Number(extra.phaseDone ?? 0)),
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

/** Choose a period in the time filter. */
async function choosePeriod(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: /^Filter: / }).click()
  await page.getByRole('menuitemradio', { name: new RegExp(`^${name}`) }).click()
  await expect(page.getByRole('button', { name: `Filter: ${name}` })).toBeVisible()
}

test.beforeAll(async () => {
  test.setTimeout(240_000)
  server = await startHostedServer('dashboard-rows', 9497, {})
})

test.afterAll(async () => {
  await server?.stop()
})

async function signUp(page: Page): Promise<void> {
  await showAllPlans(page)
  const response = await page.context().request.post(`${server.url}/api/auth/sign-up/email`, {
    headers: { origin: server.url },
    data: { name: 'Olive Owner', email: `olive-${Date.now()}@example.com`, password: 'invented-password-1' },
  })
  expect(response.ok(), await response.text()).toBe(true)
}

/** A signed-in dashboard whose plan list is answered here. */
async function open(page: Page, size: { name: string; width: number; height: number }, rows: Row[] = plans(), ready = 'library'): Promise<ProjectHost & { rows: Row[]; reads: () => number }> {
  const projects = new ProjectAnswers(rows)
  let reads = 0
  await page.setViewportSize(size)
  await signUp(page)
  await page.route(/\/api\/account\/changes/, (route) => {
    reads += 1
    return route.fulfill({ json: { account: 'olive', seq: reads, full: true, agents: [], plans: rows, removed: [], created: projects.created, looks: projects.looks, measuring: 0 } })
  })
  await page.route(/\/api\/account\/projects(\/plans)?$/, (route) => {
    return route.fulfill(projects.answer(route.request().method(), new URL(route.request().url()).pathname, route.request().postDataJSON()))
  })
  await page.goto(`${server.url}/dashboard`)
  await chevron(page, ready).waitFor()
  // The page answers clicks once React has it, and its first rows have risen in.
  await expect(page.locator('.dash-list')).toHaveAttribute('data-shift', 'quiet')
  await diagramsReady(page)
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
    await checkRowClicks(page, rowPlans())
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
        Object.assign(bike, { phaseDone: 4, steps: chain(7, 4), agentConnected: true, heartbeatAt: Date.now() })
        const before = reads()
        await page.getByRole('button', { name: 'Refresh' }).dispatchEvent('click')
        await expect.poll(reads).toBeGreaterThan(before)
      },
      '4 of 7',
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

  test(`${size.name}: the Delete question closes only when it may`, async ({ page }) => {
    const { rows } = await open(page, size)
    await checkDelete(page, rows, 'bike')
  })

  test(`${size.name}: Settings open, change section, and close`, async ({ page }) => {
    await open(page, size)
    const settings = page.getByRole('dialog', { name: 'Settings' })
    const show = async () => {
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('living-plan-open-settings', { detail: { section: 'agents' } })))
      await settings.waitFor()
      await dialogStill(page)
    }
    const closed = async () => {
      await expect(settings).toBeHidden()
      await expect(page).toHaveURL(`${server.url}/dashboard`)
    }
    await show()
    await checkShape(page)
    expect(await settings.evaluate((node) => node === document.activeElement)).toBe(true)
    const top = await settings.evaluate((node) => node.getBoundingClientRect().top)
    expect(top).toBeGreaterThan(40)
    await settings.getByRole('button', { name: 'General' }).click()
    await expect(page).toHaveURL(/settings=general/)
    await settings.getByRole('button', { name: 'Close settings' }).click()
    await closed()
    await show()
    await page.keyboard.press('Escape')
    await closed()
    await show()
    await page.goBack()
    await closed()
    await show()
    await page.mouse.click(5, 5)
    await closed()
    await page.goForward()
    await settings.waitFor()
    await dialogStill(page)
    await page.goBack()
    await closed()
    // A link to a section opens it, and closing leaves the page.
    await page.goto(`${server.url}/dashboard?settings=usage`)
    await settings.getByRole('heading', { name: 'Usage' }).waitFor()
    await dialogStill(page)
    await page.keyboard.press('Escape')
    await closed()
    if (size.name === 'desktop') return

    // A long section scrolls under the finger. At its top, and from the handle, a swipe down closes.
    await show()
    const pane = settings.locator('.settings-pane')
    await settings.getByRole('heading', { name: 'Agents' }).first().waitFor()
    // Longer than the screen, whatever its text is.
    await pane.evaluate((node) => ((node.lastElementChild as HTMLElement).style.paddingBottom = '400px'))
    await expect.poll(() => pane.evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(400)
    await pane.evaluate((node) => (node.scrollTop = 400))
    await swipeDown(page, 250, 300)
    await dialogStill(page)
    await expect(settings).toBeVisible()
    expect(await pane.evaluate((node) => node.scrollTop)).toBeLessThan(400)
    const last = await pane.evaluate((node) => {
      node.scrollTop = node.scrollHeight
      return node.lastElementChild!.getBoundingClientRect().bottom
    })
    expect(last).toBeLessThanOrEqual(size.height)
    await swipeDown(page, 40)
    await dialogStill(page)
    await expect(settings).toBeVisible()
    // It goes down once. It does not come up again while the page goes back.
    await page.evaluate(() => {
      const tops: number[] = []
      const watch = () => {
        const node = document.querySelector('.settings-dialog')
        if (node) tops.push(node.getBoundingClientRect().top)
        Object.assign(window, { __tops: tops })
        requestAnimationFrame(watch)
      }
      watch()
    })
    await swipeDown(page, 400)
    await closed()
    const tops = await page.evaluate(() => (window as Window & { __tops?: number[] }).__tops ?? [])
    const lowest = tops.findIndex((value) => value > 400)
    expect(lowest).toBeGreaterThan(0)
    expect(Math.min(...tops.slice(lowest))).toBeGreaterThan(400)
  })

  for (const [what, check] of [
    ['plans are grouped by project, and collapsed sections stay collapsed', checkSections],
    ['the Group by project switch gives the flat list back', checkGroupSwitch],
    ['a plan moves to another project', checkMove],
    ['the list of projects renames, merges, and removes', checkManageList],
    ['a section has a menu to rename and remove its project', checkSectionMenu],
    ['a plan is dragged to another section', checkDrag],
    ['a dragged plan scrolls the page at its edges', checkDragScroll],
    ['a dropped plan glides to its new section', checkDropMotion],
    ['a plan dropped twice stays at its last place', checkDropTwice],
    ['a section grows and shrinks', checkSectionMotion],
    ['a refresh during a press waits for it', checkPressDuringRefresh],
    ['several plans are selected and move together', checkSelection],
    ['a project is created before a plan uses it', checkNewProject],
    ['the icon of a section changes its color and icon', checkLookButton],
    ['the project dialogs change the color and the icon', checkLookDialog],
    ['a color choice on its way is not lost to the dialog', checkLookOrder],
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

test('a new day begins on an open dashboard by itself, when no plan changed', async ({ page }) => {
  const evening = new Date(2026, 5, 17, 23, 50)
  await page.clock.install({ time: evening })
  const finished = row('podcast', 'Podcast notes template', 0, {
    status: 'executed',
    startedAt: evening.getTime() - 5 * HOUR,
    heartbeatAt: evening.getTime() - 5 * HOUR,
    endedAt: evening.getTime() - HOUR,
  })
  await signUp(page)
  // The device keeps a copy only for the account that is signed in.
  const { user } = (await (await page.context().request.get(`${server.url}/api/account`)).json()) as { user: { id: string } }
  const asked: string[] = []
  await page.route(/\/api\/account\/changes/, (route) => {
    const first = !route.request().url().includes('after=1')
    asked.push(route.request().url())
    const answer = { account: user.id, seq: 1, full: first, plans: first ? [finished] : [], agents: [], removed: [], created: [], measuring: 0 }
    return route.fulfill({ json: answer })
  })
  await page.goto(`${server.url}/dashboard`)
  await chevron(page, 'podcast').waitFor()
  await choosePeriod(page, 'Today')
  await expect(page.locator('#dash-plan-podcast')).toHaveCount(1)
  await page.getByRole('button', { name: 'Activity numbers' }).click()
  const numbers = page.locator('#dash-activity .dash-facts')
  await expect(numbers).toContainText('Plans used1')
  await page.clock.fastForward(9 * HOUR)
  await expect(numbers).toContainText('Plans used0')
  expect(asked.at(-1)).toContain('after=1')
  // Its day is over, so the filter hides it too.
  await expect(page.getByText('No plans used today.')).toBeVisible()
  // The numbers cover the filter.
  await page.keyboard.press('Escape')
  await choosePeriod(page, 'This month')
  await expect(page.locator('#dash-plan-podcast')).toHaveCount(1)
  await page.getByRole('button', { name: 'Activity numbers' }).click()
  await expect(numbers).toContainText('Plans used1')
  // One step can be 24 days at most.
  await page.clock.fastForward(15 * DAY)
  await page.clock.fastForward(15 * DAY)
  await expect(page.locator('#dash-plan-podcast')).toHaveCount(0)
})

/** Make a project in the list of projects. */
async function makeProject(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'View and search options' }).click()
  await page.getByRole('button', { name: 'Manage projects' }).click()
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByRole('button', { name: 'Create' }).click()
  await page.getByRole('dialog', { name: 'Projects' }).waitFor()
  await page.getByRole('dialog', { name: 'Projects' }).getByRole('button', { name: 'Close' }).click()
}

test('a project just made shows in every period, under its new name too, until it has an older plan', async ({ page }) => {
  const { rows } = await open(page, { name: 'desktop', width: 1280, height: 900 })
  await choosePeriod(page, 'Today')
  const section = (key: string) => page.locator(`[data-project="${key}"]`)
  await makeProject(page, 'Winter market')
  await expect(section('winter market')).toBeVisible()
  await section('winter market').hover()
  await section('winter market').locator('.dash-group-menu').click()
  await page.getByRole('menuitem', { name: 'Edit project' }).click()
  await page.getByLabel('Name', { exact: true }).fill('Summer fair')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(section('summer fair')).toContainText('Summer fair')
  // The bike plan was last used 5 days ago.
  rows.find((row) => row.id === 'bike')!.project = 'Summer fair'
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(section('summer fair')).toHaveCount(0)
  await choosePeriod(page, 'All')
  await expect(section('summer fair')).toBeVisible()
})

test('an account with projects and no plans shows them on Today, after a reload too', async ({ page }) => {
  await signUp(page)
  await page.goto(`${server.url}/dashboard`)
  await expect(page.getByText('No plans yet.')).toBeVisible()
  await choosePeriod(page, 'Today')
  await makeProject(page, 'Winter market')
  await expect(page.locator('[data-project="winter market"]')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Filter: Today' })).toBeVisible()
  await expect(page.locator('[data-project="winter market"]')).toBeVisible()
})
