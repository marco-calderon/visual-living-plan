import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright'
import { renderDashboardPage } from '../src/dashboardPage.ts'
import { checkDelete } from './deletePlanChecks.ts'
import { checkRowClicks, checkRowMotion, checkUpdateMidway, rowsStill, type RowPlans } from './planRowChecks.ts'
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
} from './projectGroupChecks.ts'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const LONG_TITLE =
  "Plan the neighborhood library's summer reading challenge, from sign-up sheets and reminders to the prize draw and the closing party"
const WIDTHS = [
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
    url: `http://127.0.0.1:9477/plans/${id}/`,
    planPath: `/home/sam/plans/${id}.plan.md`,
    directory: '/home/sam/plans',
    startedAt: now - ago - DAY,
    heartbeatAt: now - ago,
    agentSeenAt: now - ago,
    durationMs: ago + DAY,
    phaseTotal: 0,
    phaseDone: 0,
    git: { isRepo: false },
    ...extra,
  }
}

const plans = () => [
  row('podcast', 'Podcast notes template', DAY, { status: 'executed', endedAt: Date.now() - DAY, phaseDone: 4, phaseTotal: 4, outcome: 'approve' }),
  row('bike', 'Bike repair log import', 5 * DAY, { phaseDone: 3, phaseTotal: 7 }),
  row('trail', 'Trail map offline mode', HOUR, { agentConnected: true, phaseDone: 2, phaseTotal: 4 }),
  row('library', LONG_TITLE, 2 * DAY, { phaseTotal: 6, interactionTotal: 3, interactionDone: 1 }),
  row('recipe', 'Move the recipe box to the new search index', 2 * HOUR, { phaseDone: 2, phaseTotal: 9, pendingCount: 1 }),
]

const ROW_PLANS: RowPlans = {
  short: { id: 'bike', url: 'http://127.0.0.1:9477/plans/bike/' },
  long: 'library',
  next: 'trail',
  finished: 'podcast',
}

let browser: Browser

before(async () => {
  browser = await chromium.launch({ args: ['--no-sandbox'] })
})

after(async () => {
  await browser?.close()
})

type Host = ProjectHost & { page: Page; deleted: string[]; polls: () => number; errors: string[]; rows: Row[] }

/** The local dashboard with its API answered here. A deleted plan leaves the next answer. */
async function open(size: { width: number; height: number }, rows: Row[] = plans()): Promise<Host> {
  const page = await browser.newPage({ viewport: size })
  const deleted: string[] = []
  const server = new ProjectAnswers(rows)
  const errors: string[] = []
  let polls = 0
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === '/dashboard') return route.fulfill({ contentType: 'text/html', body: renderDashboardPage() })
    if (url.pathname === '/api/dashboard') {
      polls += 1
      const now = Date.now()
      const summary = { period: 'day', label: 'Today', from: now - HOUR, to: now, plans: 3, started: 1, running: 4, active: 1, questions: 3, durationMs: HOUR }
      return route.fulfill({ json: { summary, plans: rows.filter((entry) => !deleted.includes(entry.id)), projects: server.list().projects } })
    }
    if (url.pathname === '/api/dashboard/search') {
      return route.fulfill({ json: { terms: ['recipe'], version: url.searchParams.get('version') ?? 'live', searchedPlans: 5, plans: [], truncated: false } })
    }
    if (url.pathname.startsWith('/api/dashboard/projects')) {
      return route.fulfill(server.answer(route.request().method(), url.pathname, route.request().postDataJSON()))
    }
    if (route.request().method() === 'DELETE') {
      deleted.push(url.pathname.split('/').pop() ?? '')
      return route.fulfill({ json: { ok: true } })
    }
    return route.abort()
  })
  await page.goto('http://127.0.0.1:9477/dashboard')
  await page.waitForFunction(() => !document.querySelector('#plans')?.hasAttribute('aria-busy'))
  return { page, deleted, server, polls: () => polls, errors, rows }
}

const titles = (page: Page) => page.locator('.dash-row-title').allTextContents()
const toggle = (page: Page, id: string) => page.locator(`[data-plan="${id}"] .dash-chevron`)

for (const size of WIDTHS) {
  test(`${size.name}: each plan is one line, waiting plans first, with its question in sight`, async () => {
    const { page, errors } = await open(size)
    try {
      assert.deepEqual((await titles(page)).map((title) => title.slice(0, 5)), ['Move ', 'Plan ', 'Trail', 'Bike ', 'Podca'])
      const heights = await page.locator('.dash-row-head').evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height))
      assert.ok(heights.every((height) => height >= 44 && height <= 56), heights.join())
      assert.equal(await page.locator('[data-plan="recipe"] .dash-ask').innerText(), '1 question')
      assert.equal(await page.locator('[data-plan="library"] .dash-ask').innerText(), '2 questions')
      assert.equal(await page.locator('[data-plan="bike"] .dash-ask').count(), 0)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), size.width)
      // Zero progress draws the track alone. Partial progress fills part of it.
      assert.equal(await page.locator('[data-plan="library"] .dash-ring circle').count(), 1)
      assert.equal(await page.locator('[data-plan="bike"] .dash-ring circle[stroke-dasharray]').count(), 1)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  test(`${size.name}: a row opens in place with its full title, facts, and actions, one at a time`, async () => {
    const { page } = await open(size)
    try {
      const title = page.locator('[data-plan="library"] .dash-row-title')
      const cut = () => title.evaluate((node) => [node, node.firstElementChild!].some((part) => part.scrollWidth > part.clientWidth && part.clientWidth > 0))
      if (size.name === 'phone') assert.equal(await cut(), true)
      await toggle(page, 'library').click()
      await rowsStill(page)
      assert.equal(await cut(), false)
      const body = page.locator('[data-plan="library"] .dash-row-body')
      assert.match(await body.innerText(), /0 of 6 phases\s+1 of 3 answered/)
      assert.equal(await body.locator('.dash-phase-bar i').count(), 6)
      // The chevron and the ring stay level with the title's first line, however far it wraps.
      const [titleBox, chevronBox, ringBox] = await Promise.all(
        [title, toggle(page, 'library'), page.locator('[data-plan="library"] .dash-ring')].map((part) => part.boundingBox()),
      )
      assert.ok(titleBox && chevronBox && ringBox)
      if (size.name === 'phone') assert.ok(titleBox.height > 80)
      for (const box of [chevronBox, ringBox]) assert.ok(Math.abs(box.y + box.height / 2 - (titleBox.y + 11.5)) < 1.5)
      // It keeps its place at the end of the line, under the other rows' chevrons.
      assert.equal(chevronBox.x, (await toggle(page, 'recipe').boundingBox())?.x)
      const link = body.getByRole('link', { name: 'Open plan' })
      assert.equal(await link.getAttribute('href'), 'http://127.0.0.1:9477/plans/library/')
      const [openBox, deleteBox] = [await link.boundingBox(), await body.getByRole('button', { name: 'Delete' }).boundingBox()]
      assert.ok(openBox && deleteBox && deleteBox.x - (openBox.x + openBox.width) > 60)
      for (const box of [openBox, deleteBox]) assert.ok(box.width >= 44 && box.height >= 44)
      // Icons only: the names are for screen readers and tooltips.
      assert.equal(await body.locator('.dash-row-actions').innerText(), '')
      assert.equal(await body.locator('.dash-row-actions svg').count(), 3)

      // The keyboard opens another row, which closes the first and keeps focus.
      await toggle(page, 'podcast').focus()
      await page.keyboard.press('Enter')
      await rowsStill(page)
      assert.equal(await body.isVisible(), false)
      assert.equal(await page.evaluate(() => document.activeElement?.closest('.dash-row')?.getAttribute('data-plan')), 'podcast')
      assert.equal(await page.locator('.dash-chevron[aria-expanded="true"]').count(), 1)
      // A finished plan has no page to open.
      assert.equal(await page.getByRole('link', { name: 'Open plan' }).count(), 0)
      await page.keyboard.press('Space')
      assert.equal(await page.locator('.dash-chevron[aria-expanded="true"]').count(), 0)
    } finally {
      await page.close()
    }
  })

  test(`${size.name}: the title opens the plan, and a click anywhere else expands or collapses the row`, { timeout: 60_000 }, async () => {
    const { page, errors } = await open(size)
    try {
      await checkRowClicks(page, ROW_PLANS, size.name === 'phone')
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  test(`${size.name}: a row grows and shrinks smoothly, and the rows below move with it`, { timeout: 60_000 }, async () => {
    const { page, errors } = await open(size)
    try {
      await checkRowMotion(page, ROW_PLANS)
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  test(`${size.name}: a live update while a row moves waits for it`, { timeout: 60_000 }, async () => {
    const { page, rows, polls } = await open(size)
    try {
      await checkUpdateMidway(
        page,
        'bike',
        'podcast',
        async () => {
          // The plan gains a phase and, with an agent on it, moves up.
          Object.assign(rows.find((entry) => entry.id === 'bike')!, { phaseDone: 4, agentConnected: true, heartbeatAt: Date.now() })
          const before = polls()
          await page.locator('#refresh').dispatchEvent('click')
          while (polls() === before) await page.waitForTimeout(10)
        },
        '4 of 7 phases',
      )
      assert.equal((await titles(page)).findIndex((title) => title.startsWith('Bike')), 2)

      // A row that is already open is drawn again without moving.
      await page.evaluate(() => {
        const seen = window as Window & { __runs?: number }
        seen.__runs = 0
        document.addEventListener('transitionrun', (event) => {
          if ((event.target as Element).matches('.dash-row-fold, .dash-row-name')) seen.__runs! += 1
        })
      })
      Object.assign(rows.find((entry) => entry.id === 'bike')!, { phaseDone: 5 })
      await page.locator('#refresh').dispatchEvent('click')
      await page.locator('.dash-counts').getByText('5 of 7 phases').waitFor()
      assert.equal(await page.evaluate(() => (window as Window & { __runs?: number }).__runs), 0)
    } finally {
      await page.close()
    }
  })

  test(`${size.name}: Delete asks first`, async () => {
    const { page, deleted } = await open(size)
    try {
      await toggle(page, 'library').click()
      await page.locator('.dash-delete').click()
      const dialog = page.getByRole('alertdialog', { name: 'Delete this plan?' })
      assert.match(await dialog.innerText(), /summer reading challenge/)
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      assert.deepEqual(deleted, [])
      await page.locator('.dash-delete').click()
      await dialog.getByRole('button', { name: 'Delete' }).click()
      await toggle(page, 'library').waitFor({ state: 'detached' })
      assert.deepEqual(deleted, ['library'])
    } finally {
      await page.close()
    }
  })

  test(`${size.name}: the Delete question closes only when it may`, { timeout: 60_000 }, async () => {
    const { page, rows, errors } = await open(size)
    try {
      await checkDelete(page, rows, 'bike')
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  test(`${size.name}: the tabs, the status choices, and search all reach the list`, async () => {
    const { page } = await open(size)
    try {
      assert.deepEqual(
        (await page.locator('.dash-tabs .dash-tab').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ')),
        ['All 5', 'Waiting 2', 'Working 1', 'Finished 1'],
      )
      await page.getByRole('button', { name: 'Waiting 2' }).click()
      assert.equal((await titles(page)).length, 2)

      const options = page.getByRole('button', { name: 'Filter and search options' })
      await options.click()
      const popover = page.locator('#dash-options')
      const box = await popover.boundingBox()
      assert.ok(box && box.x >= 0 && box.x + box.width <= size.width)
      await page.getByLabel('Interrupted').check()
      assert.equal(await page.locator('#empty').innerText(), 'No interrupted plans today.')
      assert.equal(await options.getAttribute('data-on'), '')
      await page.getByLabel('Idle').check()
      assert.deepEqual((await titles(page)).map((title) => title.slice(0, 5)), ['Move ', 'Plan ', 'Bike '])
      await page.keyboard.press('Escape')
      assert.equal(await popover.isVisible(), false)

      await page.getByRole('searchbox').fill('recipe')
      await page.locator('#search-view').waitFor()
      assert.equal(await page.locator('#plans').isVisible(), false)
      await page.getByRole('button', { name: 'Clear' }).click()
      assert.equal(await page.locator('#plans').isVisible(), true)

      await page.getByRole('button', { name: 'Activity numbers' }).click()
      const numbers = await page.locator('#dash-activity').boundingBox()
      assert.ok(numbers && numbers.x >= 0 && numbers.x + numbers.width <= size.width)
      assert.match(await page.locator('#stats').innerText(), /Agents connected\s+1 of 4/)
    } finally {
      await page.close()
    }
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
    test(`${size.name}: ${what}`, { timeout: 60_000 }, async () => {
      const host = await open(size, projectPlans(row))
      try {
        await check(host)
        assert.deepEqual(host.errors, [])
      } finally {
        await host.page.close()
      }
    })
  }

  test(`${size.name}: an open project menu follows its section when a live update moves it`, async () => {
    const { page, rows, errors } = await open(size, projectPlans(row))
    try {
      const button = page.getByRole('button', { name: 'Menu for Community garden' })
      await button.click()
      const before = await button.boundingBox()
      Object.assign(rows.find((entry) => entry.id === 'bed-0')!, { interactionTotal: 1, interactionDone: 0, heartbeatAt: Date.now() })
      // The count changes too, so the section's head is a new one.
      rows.push(row('bed-new', 'Garden bed for herbs', 0, { project: 'Community garden' }))
      await page.waitForFunction((y) => document.querySelector('[aria-label="Menu for Community garden"]')!.getBoundingClientRect().y < y - 20, before!.y)
      const [now, menu] = [await button.boundingBox(), await page.getByRole('menu').boundingBox()]
      assert.ok(now && menu && Math.abs(menu.y - (now.y + now.height + 4)) <= 1, JSON.stringify([now, menu]))
      assert.equal(await button.getAttribute('aria-expanded'), 'true')
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Menu for Community garden')
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })

  test(`${size.name}: an account with no plans says what will show up`, async () => {
    const { page } = await open(size, [])
    try {
      assert.match(await page.locator('#empty').innerText(), /No plans today\.\s+When an agent serves a plan/)
      assert.equal(await page.locator('.dash-row').count(), 0)
      assert.equal(await page.locator('#list-head').isVisible(), false)
    } finally {
      await page.close()
    }
  })
}

test('a refresh keeps the open row and focus, and a long list shows the rest on demand', async () => {
  const many = Array.from({ length: 15 }, (_, index) => row(`many-${index}`, `Garden bed ${index}`, index * HOUR))
  const { page, rows, polls } = await open(WIDTHS[1]!, many)
  try {
    assert.equal(await page.locator('.dash-row').count(), 12)
    await toggle(page, 'many-3').click()
    await page.locator('[data-plan="many-3"] .dash-delete').focus()
    // The plan gains a phase, so its row is drawn again.
    Object.assign(rows[3]!, { phaseTotal: 2, phaseDone: 1 })
    const before = polls()
    await page.locator('#refresh').dispatchEvent('click')
    await page.locator('[data-plan="many-3"] .dash-counts').getByText('1 of 2 phases').waitFor()
    assert.ok(polls() > before)
    assert.equal(await toggle(page, 'many-3').getAttribute('aria-expanded'), 'true')
    assert.equal(await page.evaluate(() => document.activeElement?.className), 'dash-delete')
    await page.getByRole('button', { name: 'Show 3 more' }).click()
    assert.equal(await page.locator('.dash-row').count(), 15)
    assert.equal(await page.locator('#more').isVisible(), false)
  } finally {
    await page.close()
  }
})

test('a row drawn again behind the Move to project dialog still gets the focus back', async () => {
  const { page, rows } = await open(WIDTHS[1]!, projectPlans(row))
  try {
    await toggle(page, 'recipe').click()
    const move = page.locator('[data-plan="recipe"] [aria-label="Move to project"]')
    const leave = {
      name: async () => {
        await page.getByLabel('New project').fill('Cook book')
        await page.keyboard.press('Enter')
      },
      escape: () => page.keyboard.press('Escape'),
      cancel: () => page.locator('#move-dialog-cancel').press('Enter'),
      choice: () => page.locator('.dash-move-list').getByRole('button', { name: 'Trail guide' }).press('Enter'),
    }
    for (const [way, close] of Object.entries(leave)) {
      await rowsStill(page)
      await move.press('Enter')
      await page.getByRole('dialog').waitFor()
      Object.assign(rows.find((entry) => entry.id === 'recipe')!, { title: `Recipe box, ${way}` })
      await page.locator('#refresh').dispatchEvent('click')
      await page.waitForFunction((title) => document.querySelector('[data-plan="recipe"] .dash-row-title')?.textContent?.includes(title), `Recipe box, ${way}`)
      await close()
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      // Past the moment in which the browser drops the focus of a closed dialog.
      await page.waitForTimeout(200)
      const held = await page.evaluate(() => [document.activeElement?.closest('.dash-row')?.getAttribute('data-plan'), document.activeElement?.getAttribute('aria-label')])
      assert.deepEqual(held, ['recipe', 'Move to project'], way)
    }
  } finally {
    await page.close()
  }
})

test('the second press of a slow double-click does not press Show more, which slid under it', async () => {
  const many = Array.from({ length: 15 }, (_, index) => row(`many-${index}`, `Garden bed ${index}`, index * HOUR))
  const { page } = await open({ width: 1280, height: 1400 }, many)
  try {
    await toggle(page, 'many-11').click()
    await rowsStill(page)
    const more = page.getByRole('button', { name: 'Show 3 more' })
    const line = await page.locator('[data-plan="many-11"] .dash-counts').boundingBox()
    assert.ok(line)
    await page.mouse.click(line.x + 8, line.y + line.height / 2)
    await rowsStill(page)
    // Pressed as soon as the button is under the pointer.
    await page.waitForFunction(([x, y]) => document.elementFromPoint(x!, y!)?.id === 'more', [line.x + 8, line.y + line.height / 2])
    await page.mouse.down({ clickCount: 2 })
    await page.mouse.up({ clickCount: 2 })
    await page.waitForTimeout(300)
    await rowsStill(page)
    assert.equal(await page.locator('.dash-row').count(), 12)
    assert.equal(await toggle(page, 'many-11').getAttribute('aria-expanded'), 'true')
    // The next press on it counts.
    await more.click()
    await page.waitForFunction(() => document.querySelectorAll('.dash-row').length === 15)
  } finally {
    await page.close()
  }
})

test('the title bar is one line on a narrow phone, and the logo opens the running plans', async () => {
  const { page } = await open({ width: 375, height: 667 })
  try {
    assert.ok((await page.locator('header.titlebar').boundingBox())!.height < 64)
    assert.equal(await page.locator('.logo-btn').getAttribute('href'), '/')
    assert.equal(await page.getByRole('link', { name: 'Progress of all plans' }).getAttribute('href'), '/progress')
  } finally {
    await page.close()
  }
})
