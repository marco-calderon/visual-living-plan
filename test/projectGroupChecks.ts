import assert from 'node:assert/strict'
import type { Page } from 'playwright'
import { lookBeside, lookChange, looksRenamed, withLook, type ProjectLook, type ProjectLooks } from '../src/projectLook.ts'
import { findProject, joinsProject, listProjects, newProject, planProjectChange, plansMove, projectChange, type ProjectChange } from '../src/planProject.ts'
import { chevron, rowPart, rowsStill } from './planRowChecks.ts'

const HOUR = 3_600_000

type ProjectRow = Record<string, unknown> & { id: string }

/** The projects of these rows, as both servers keep and answer them. */
export class ProjectAnswers {
  moves: Array<{ ids: string[]; project: string | null }> = []
  changes: ProjectChange[] = []
  /** Projects made on the page. They stay without a plan. */
  created: string[] = []
  looks: ProjectLooks = {}
  /** The requests that changed only a look. */
  lookChanges: Array<{ project: string; look: ProjectLook }> = []
  failing = false

  constructor(readonly rows: ProjectRow[]) {}

  list() {
    const plans = this.rows.map((row) => ({ id: row.id, project: (row.project as string | null | undefined) ?? null, usedAt: row.heartbeatAt as number }))
    return listProjects(plans, this.created)
  }

  /** Answers a request to `…/projects` or `…/projects/plans`. */
  answer(method: string, path: string, body: unknown): { status: number; json: unknown } {
    if (this.failing) return { status: 500, json: { error: 'Broken' } }
    const list = this.list()
    if (path.endsWith('/projects/plans')) {
      const move = plansMove(body)
      if ('error' in move) return { status: 400, json: move }
      const project = move.choice || null
      const moved = this.rows.filter((row) => move.ids.includes(row.id))
      for (const row of moved) row.project = project
      this.moves.push({ ids: move.ids, project })
      return { status: 200, json: { ok: true, project, plans: moved.map((row) => row.id) } }
    }
    if (method === 'GET') return { status: 200, json: list }
    if (method === 'POST') {
      const made = newProject(body)
      if ('error' in made) return { status: 400, json: made }
      const taken = findProject(made.name, list.projects)
      if (taken) return { status: 409, json: { error: 'Taken', name: taken.name } }
      this.created.push(made.name)
      const look = lookBeside(body)
      if (look) this.looks = withLook(this.looks, made.name, look)
      return { status: 201, json: { ok: true, name: made.name } }
    }
    const looking = lookChange(body)
    if (looking && !('error' in looking)) {
      this.lookChanges.push(looking)
      this.looks = withLook(this.looks, looking.project, looking.look)
      return { status: 200, json: { ok: true, name: looking.project } }
    }
    this.changes.push(body as ProjectChange)
    const change = projectChange(body)
    if ('error' in change) return { status: 400, json: change }
    const planned = planProjectChange(change, list.projects, new Map(), this.created)
    if (planned.status === 'missing') return { status: 404, json: { error: 'Not found' } }
    if (planned.status === 'taken') return { status: 409, json: { error: 'Taken', name: planned.name } }
    this.created = planned.created
    this.looks = looksRenamed(this.looks, change.project, planned.choice || null, joinsProject(change, list.projects), lookBeside(body) ?? undefined)
    const moved = this.rows.filter((row) => typeof row.project === 'string' && row.project.toLowerCase() === planned.key)
    for (const row of moved) row.project = planned.choice || null
    return { status: 200, json: { ok: true, name: planned.choice || null, plans: moved.length } }
  }
}

/**
 * The project sections, checked the same way on the local service (test/dashboardList.test.ts) and
 * the hosted app (e2e/hosted-dashboard-rows.spec.ts). The page must list the plans of `projectPlans`,
 * and `server` must answer its list of projects and every change of them.
 */
export type ProjectHost = { page: Page; server: ProjectAnswers }

/** Seven garden plans and one with two questions, one with an agent, one finished, and one without a project. */
export const projectPlans = (row: (id: string, title: string, ago: number, extra?: Record<string, unknown>) => Record<string, unknown> & { id: string }) => [
  ...Array.from({ length: 7 }, (_, index) => row(`bed-${index}`, `Garden bed ${index}`, (index + 2) * HOUR, { project: 'Community garden' })),
  row('recipe', 'Move the recipe box to the new search index', 30 * HOUR, { project: 'Recipe box', interactionTotal: 3, interactionDone: 1 }),
  row('trail', 'Trail map offline mode', 3 * HOUR, { project: 'Trail guide', agentConnected: true }),
  row('podcast', 'Podcast notes template', 40 * HOUR, { project: 'Trail guide', status: 'executed', endedAt: Date.now() - 40 * HOUR }),
  row('loose', 'Plan the closing party', HOUR),
]

/** Without the copy of a section that fades out. */
const heads = (page: Page) => page.locator('.dash-rows:not(.dash-leaving) .dash-group-name').allTextContents()
const head = (page: Page, name: string) => page.locator('.dash-group-toggle', { hasText: name })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Move to project' })

/** The open dialog. */
const OPEN_DIALOG = '.sheet-popup, .plan-alert-content, .settings-dialog'

/** Waits until the dialog has stopped moving. */
export async function dialogStill(page: Page) {
  await page.waitForFunction((selector) => {
    const open = [...document.querySelectorAll<HTMLElement>(selector)]
    return open.length === 1 && !open[0]!.hasAttribute('data-starting-style') && open[0]!.getAnimations().length === 0
  }, OPEN_DIALOG)
}

export const isPhone = (page: Page) => page.viewportSize()!.width <= 720

/** A window in the middle on a computer. On a phone a drawer, as wide as the screen and at its bottom edge. */
export async function checkShape(page: Page) {
  await dialogStill(page)
  const view = page.viewportSize()!
  const box = await page.evaluate((selector) => document.querySelector(selector)!.getBoundingClientRect().toJSON(), OPEN_DIALOG)
  if (isPhone(page)) {
    assert.deepEqual([box.left, box.width], [0, view.width])
    // Base UI's drawer goes on below the edge of the screen.
    assert.ok(box.top >= 40 && box.bottom >= view.height - 1, JSON.stringify(box))
  } else {
    assert.ok(Math.abs(box.left + box.width / 2 - view.width / 2) <= 1 && Math.abs(box.top + box.height / 2 - view.height / 2) <= 1, JSON.stringify(box))
  }
}

/** One finger down on the drawer, from its handle or from a point below it. */
export async function swipeDown(page: Page, distance: number, below = 8) {
  await dialogStill(page)
  const top = await page.evaluate((selector) => document.querySelector(selector)!.getBoundingClientRect().top, OPEN_DIALOG)
  const session = await page.context().newCDPSession(page)
  const x = page.viewportSize()!.width / 2
  const at = (y: number) => [{ x, y: top + below + y }]
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) })
  for (let step = 1; step <= 10; step += 1) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at((distance * step) / 10) })
    await page.waitForTimeout(16)
  }
  // The finger rests before it lifts, so only the distance counts.
  await page.waitForTimeout(150)
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(distance) })
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await session.detach()
}

/** The plans under a section head, in order. */
const under = (page: Page, name: string) =>
  page.evaluate((wanted) => {
    const found: string[] = []
    let current = ''
    for (const item of document.querySelectorAll('.dash-rows > li')) {
      if (item.matches('.dash-group')) current = item.querySelector('.dash-group-name')?.textContent ?? ''
      else if (current === wanted && item.matches('.dash-row')) found.push(item.querySelector('.dash-row-title a, .dash-row-title')?.textContent?.trim() ?? '')
    }
    return found
  }, name)

const noSideScroll = async (page: Page) =>
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the page scrolls sideways')

/** Order, counts, "Show more", collapsing, and what a reload remembers. */
export async function checkSections({ page }: ProjectHost) {
  await head(page, 'Recipe box').waitFor()
  assert.deepEqual(await heads(page), ['Recipe box', 'Trail guide', 'Community garden', 'No project'])
  assert.equal(await head(page, 'Community garden').locator('.dash-group-count').innerText(), '7')
  await page.getByRole('button', { name: /^Community garden\s*7 plans$/ }).waitFor()
  assert.deepEqual(await under(page, 'No project'), ['Plan the closing party'])
  await noSideScroll(page)
  const box = await head(page, 'Trail guide').boundingBox()
  assert.ok(box && box.height >= 44)

  // Five plans, then the rest on demand, with the focus on the first new one.
  assert.equal((await under(page, 'Community garden')).length, 5)
  await page.getByRole('button', { name: 'Show 2 more in Community garden' }).focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelectorAll('.dash-group-more').length === 0)
  assert.equal((await under(page, 'Community garden')).length, 7)
  assert.equal(await page.evaluate(() => document.activeElement?.closest('.dash-row')?.querySelector('.dash-row-title')?.textContent?.trim()), 'Garden bed 5')

  // Collapsed from the keyboard: the plans go, the questions stay in sight, and the focus stays.
  assert.equal(await head(page, 'Recipe box').locator('.dash-ask').count(), 0)
  await head(page, 'Recipe box').focus()
  await page.keyboard.press('Enter')
  await head(page, 'Recipe box').locator('.dash-ask').waitFor()
  assert.equal(await head(page, 'Recipe box').locator('.dash-ask').innerText(), '2 questions')
  assert.equal(await head(page, 'Recipe box').getAttribute('aria-expanded'), 'false')
  await rowsStill(page)
  assert.deepEqual(await under(page, 'Recipe box'), [])
  assert.equal(await page.evaluate(() => document.activeElement?.querySelector('.dash-group-name')?.textContent), 'Recipe box')

  // A tab keeps only the sections with plans in it.
  await page.locator('.dash-tabs [data-filter="finished"]').click()
  await page.waitForFunction(() => document.querySelectorAll('.dash-group').length === 1)
  assert.deepEqual(await heads(page), ['Trail guide'])

  await page.reload()
  await head(page, 'Recipe box').waitFor()
  await page.waitForFunction(() => document.querySelectorAll('.dash-group-toggle[aria-expanded="false"]').length === 1)
  assert.equal(await head(page, 'Recipe box').getAttribute('aria-expanded'), 'false')
}

/** The switch in the options menu, and what a reload remembers of it. */
export async function checkGroupSwitch({ page }: ProjectHost) {
  await head(page, 'Recipe box').waitFor()
  const options = page.getByRole('button', { name: 'View and search options' })
  const choice = page.getByLabel('Group by project')
  await options.click()
  assert.equal(await choice.isChecked(), true)
  await choice.uncheck()
  await page.waitForFunction(() => !document.querySelector('.dash-group'))
  assert.equal(await page.locator('.dash-row').count(), 11)
  await page.reload()
  await chevron(page, 'recipe').waitFor()
  await page.waitForFunction(() => !document.querySelector('.dash-group'))
  await options.click()
  assert.equal(await choice.isChecked(), false)
  await choice.check()
  await head(page, 'Recipe box').waitFor()
}

/** Move to a listed project, a new one, and none; a failed move; and leaving without a move. */
export async function checkMove({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  // A collapsed target opens, so the plan stays in sight.
  await head(page, 'Trail guide').click()
  await page.waitForFunction(() => document.querySelectorAll('.dash-group-toggle[aria-expanded="false"]').length === 1)
  await chevron(page, 'recipe').click()
  await rowsStill(page)
  const button = rowPart(page, 'recipe', '[aria-label="Move to project"]')
  const size = await button.boundingBox()
  assert.ok(size && size.width >= 44 && size.height >= 44)
  await button.click()
  await dialog(page).waitFor()
  assert.match(await dialog(page).innerText(), /Move the recipe box/)
  assert.deepEqual(await dialog(page).locator('.dash-move-list button').allInnerTexts(), ['Community garden', 'Recipe box', 'Trail guide', 'No project'])
  assert.equal(await dialog(page).locator('[aria-current="true"]').innerText(), 'Recipe box')
  await noSideScroll(page)
  await checkShape(page)

  // Escape moves nothing and gives the focus back.
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'hidden' })
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Move to project')
  assert.deepEqual(server.moves, [])

  // A failed move says so and keeps the dialog.
  server.failing = true
  await button.click()
  await dialog(page).getByRole('button', { name: 'Trail guide' }).click()
  await dialog(page).getByRole('alert').waitFor()
  assert.equal(await dialog(page).getByRole('alert').innerText(), 'Could not move the plan. Try again.')
  server.failing = false
  await dialog(page).getByRole('button', { name: 'Trail guide' }).click()
  await dialog(page).waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.querySelectorAll('.dash-group').length === 3)
  assert.deepEqual(await heads(page), ['Trail guide', 'Community garden', 'No project'])
  assert.equal((await under(page, 'Trail guide'))[0], 'Move the recipe box to the new search index')
  assert.equal(await head(page, 'Trail guide').getAttribute('aria-expanded'), 'true')
  // The row stays open, and the focus stays on its button.
  assert.equal(await chevron(page, 'recipe').getAttribute('aria-expanded'), 'true')
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Move to project')

  // The project it is in now has the mark. A new name makes a section.
  await button.click()
  assert.equal(await dialog(page).locator('[aria-current="true"]').innerText(), 'Trail guide')
  await dialog(page).getByLabel('New project').fill('Cook book')
  await page.keyboard.press('Enter')
  await dialog(page).waitFor({ state: 'hidden' })
  await head(page, 'Cook book').waitFor()

  await button.click()
  await dialog(page).getByRole('button', { name: 'No project' }).click()
  await dialog(page).waitFor({ state: 'hidden' })
  await head(page, 'Cook book').waitFor({ state: 'detached' })
  assert.equal((await under(page, 'No project')).length, 2)
  assert.deepEqual(server.moves, [
    { ids: ['recipe'], project: 'Trail guide' },
    { ids: ['recipe'], project: 'Cook book' },
    { ids: ['recipe'], project: null },
  ])
}

const anyDialog = (page: Page) => page.getByRole('dialog')
const listed = (page: Page) => anyDialog(page).locator('.dash-projects button')
/** A closed dialog gives the focus back a moment after it is gone. */
const focusOn = (page: Page, label: string) =>
  page.waitForFunction((want) => [document.activeElement?.getAttribute('aria-label'), document.activeElement?.textContent?.trim()].includes(want), label, { timeout: 5000 })
const closed = (page: Page) => anyDialog(page).waitFor({ state: 'hidden' })

async function openList(page: Page) {
  await page.getByRole('button', { name: 'View and search options' }).click()
  await page.getByRole('button', { name: 'Manage projects' }).click()
  await page.getByRole('dialog', { name: 'Projects' }).waitFor()
  await listed(page).first().waitFor()
}

/** The list of projects from the options menu: rename, merge, and remove, each back to the list. */
export async function checkManageList({ page, server }: ProjectHost) {
  await head(page, 'Recipe box').waitFor()
  await openList(page)
  assert.equal(await page.locator('#dash-options').isVisible(), false)
  await checkShape(page)
  await noSideScroll(page)
  assert.deepEqual(await listed(page).locator('strong').allInnerTexts(), ['Community garden', 'Recipe box', 'Trail guide'])
  assert.deepEqual(await listed(page).locator('small').allInnerTexts(), ['7 plans, used 2h ago', '1 plan, used 1d ago', '2 plans, used 3h ago'])
  assert.match(await anyDialog(page).innerText(), /1 plan has no project\./)
  const line = await listed(page).first().boundingBox()
  assert.ok(line && line.height >= 44)

  // A failed rename says so and keeps what was typed.
  await listed(page).filter({ hasText: 'Recipe box' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit project' })
  await edit.waitFor()
  await checkShape(page)
  const name = edit.getByLabel('Name', { exact: true })
  const rename = edit.getByRole('button', { name: 'Save' })
  assert.equal(await name.inputValue(), 'Recipe box')
  assert.equal(await name.evaluate((node) => node === document.activeElement), !isPhone(page))
  assert.equal(await rename.isDisabled(), true)
  assert.match(await edit.innerText(), /Recipe box, 1 plan\n/)
  server.failing = true
  await name.fill('Cook book')
  assert.match(await edit.innerText(), /New plans that agents name “Recipe box” also go to the new name\./)
  await rename.click()
  assert.equal(await edit.getByRole('alert').innerText(), 'Could not save the project. Try again.')
  assert.equal(await name.inputValue(), 'Cook book')

  // Its own edge is not outside, and it stays open while a request runs, so a failure has a place to show.
  const box = await edit.boundingBox()
  assert.ok(box)
  await page.mouse.click(box.x + 6, box.y + 60)
  let answer = () => {}
  const waiting = new Promise<void>((resolve) => (answer = resolve))
  await page.route('**/projects', async (route) => {
    await waiting
    await route.fallback()
  })
  await rename.click()
  await page.keyboard.press('Escape')
  await page.mouse.click(5, 5)
  assert.equal(await edit.getByRole('button', { name: 'Back' }).isDisabled(), true)
  answer()
  await edit.getByRole('alert').waitFor()
  assert.equal(await name.inputValue(), 'Cook book')
  server.failing = false

  // The server finds a name in use that the page could not see: the merge is offered.
  await name.fill('Trail\u200b guide')
  await rename.click()
  await edit.getByText('“Trail guide” is in use.').waitFor()
  await edit.getByRole('button', { name: 'Merge' }).waitFor()
  await name.fill('Cook book')
  await rename.click()
  await page.getByRole('dialog', { name: 'Projects' }).waitFor()
  assert.deepEqual(await listed(page).locator('strong').allInnerTexts(), ['Community garden', 'Cook book', 'Trail guide'])

  // A list that does not arrive after the change does not hold the dialog.
  let hang = true
  await page.route('**/projects', (route) => (hang && route.request().method() === 'GET' ? undefined : route.fallback()))
  await listed(page).filter({ hasText: 'Cook book' }).click()
  await name.fill('Cookbook')
  await rename.click()
  await head(page, 'Cookbook').waitFor({ state: 'attached' })
  await page.keyboard.press('Escape')
  await closed(page)
  hang = false
  await openList(page)
  await listed(page).filter({ hasText: 'Cookbook' }).click()
  await name.fill('Cook book')
  await page.keyboard.press('Enter')
  await page.getByRole('dialog', { name: 'Projects' }).waitFor()

  // A name in use, in any capitals, says that it merges before anything is sent.
  await listed(page).filter({ hasText: 'Cook book' }).click()
  await name.fill('trail GUIDE')
  await edit.getByText('“Trail guide” is in use. The plan in “Cook book” moves to it.').waitFor()
  assert.equal(await rename.count(), 0)
  await noSideScroll(page)
  await edit.getByRole('button', { name: 'Back' }).click()
  await listed(page).filter({ hasText: 'Cook book' }).click()
  assert.equal(await name.inputValue(), 'Cook book')
  await name.fill('trail GUIDE')
  await edit.getByRole('button', { name: 'Merge' }).click()
  await page.getByRole('dialog', { name: 'Projects' }).waitFor()
  assert.deepEqual(await listed(page).locator('small').allInnerTexts(), ['7 plans, used 2h ago', '3 plans, used 3h ago'])

  // Remove asks first, and Cancel goes back.
  await listed(page).filter({ hasText: 'Community garden' }).click()
  await edit.getByRole('button', { name: 'Remove' }).click()
  const remove = page.getByRole('dialog', { name: 'Remove “Community garden”?' })
  await remove.waitFor()
  assert.match(await remove.innerText(), /Its 7 plans go to “No project”\. No plan is deleted\./)
  await remove.getByRole('button', { name: 'Cancel' }).click()
  await edit.waitFor()
  await edit.getByRole('button', { name: 'Remove' }).click()
  await remove.getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('dialog', { name: 'Projects' }).waitFor()
  assert.deepEqual(await listed(page).locator('strong').allInnerTexts(), ['Trail guide'])
  await anyDialog(page).getByRole('button', { name: 'Close' }).click()
  await closed(page)
  await focusOn(page, 'View and search options')
  assert.deepEqual(await heads(page), ['Trail guide', 'No project'])
  assert.deepEqual(
    server.changes.map((change) => [change.project, change.name, change.merge]),
    [['Recipe box', 'Trail\u200b guide', false], ['Recipe box', 'Cook book', false], ['Cook book', 'Cookbook', false], ['Cookbook', 'Cook book', false], ['Cook book', 'trail GUIDE', true], ['Community garden', null, false]],
  )
}

/** The menu on a section: its keyboard, a rename, a removal, and where the focus goes. */
export async function checkSectionMenu({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  const menuButton = (name: string) => page.getByRole('button', { name: `Menu for ${name}` })
  const menu = page.getByRole('menu')
  assert.equal(await page.locator('.dash-group-menu').count(), 3)
  const [button, toggle] = [await menuButton('Trail guide').boundingBox(), await head(page, 'Trail guide').boundingBox()]
  assert.ok(button && toggle && button.width >= 44 && button.height >= 44)
  assert.ok(button.y >= toggle.y - 1 && button.y + button.height <= toggle.y + toggle.height + 1, JSON.stringify([button, toggle]))

  // It opens and closes on a press without folding the section.
  await menuButton('Trail guide').click()
  await menu.waitFor()
  await menuButton('Trail guide').click({ force: true })
  await menu.waitFor({ state: 'hidden' })
  assert.equal(await head(page, 'Trail guide').getAttribute('aria-expanded'), 'true')

  await menuButton('Trail guide').focus()
  await page.keyboard.press('Enter')
  await menu.waitFor()
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Edit project')
  await page.keyboard.press('ArrowDown')
  await focusOn(page, 'Remove project')
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await focusOn(page, 'Menu for Trail guide')

  // Rename closes the dialog when it is done, and the focus goes to the section under its new name.
  await menuButton('Trail guide').click()
  await menu.getByRole('menuitem', { name: 'Edit project' }).click()
  const edit = page.getByRole('dialog', { name: 'Edit project' })
  await edit.waitFor()
  await edit.getByText('Trail guide, 2 plans').waitFor()
  await edit.getByLabel('Name', { exact: true }).fill('  Trail   maps ')
  await page.keyboard.press('Enter')
  await closed(page)
  await head(page, 'Trail maps').waitFor()
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Menu for Trail maps')

  // Cancel changes nothing. Remove sends the plans to "No project".
  const askRemove = async () => {
    await menuButton('Trail maps').click()
    await menu.getByRole('menuitem', { name: 'Remove project' }).click()
    await page.getByRole('dialog', { name: 'Remove “Trail maps”?' }).waitFor()
  }
  await askRemove()
  await anyDialog(page).getByRole('button', { name: 'Cancel' }).click()
  await closed(page)
  await focusOn(page, 'Menu for Trail maps')
  await askRemove()
  await anyDialog(page).getByRole('button', { name: 'Remove' }).click()
  await closed(page)
  await head(page, 'Trail maps').waitFor({ state: 'detached' })
  assert.equal((await under(page, 'No project')).length, 3)
  await focusOn(page, 'View and search options')
  assert.deepEqual(server.changes.map((change) => change.name), ['Trail maps', null])
}

/** On a phone a swipe down closes the drawer. A short one does not, and a scrolled list scrolls. */
export async function checkSwipe({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  await openList(page)
  await checkShape(page)
  await swipeDown(page, 40)
  await dialogStill(page)
  await checkShape(page)
  assert.equal(await anyDialog(page).isVisible(), true)
  await swipeDown(page, 260)
  await closed(page)
  await focusOn(page, 'View and search options')

  await chevron(page, 'recipe').click()
  await rowsStill(page)
  await rowPart(page, 'recipe', '[aria-label="Move to project"]').click()
  await dialog(page).waitFor()
  await swipeDown(page, 320)
  await closed(page)
  assert.deepEqual([server.moves, server.changes], [[], []])
}

/** One mouse or one finger that drags plans: a finger where the screen is a phone's. */
async function pointer(page: Page) {
  const session = isPhone(page) ? await page.context().newCDPSession(page) : null
  let at = { x: 0, y: 0 }
  const touch = (type: string, points: Array<{ x: number; y: number }>) => session!.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: points })
  const goTo = async (x: number, y: number) => {
    const from = at
    for (let step = 1; step <= 8; step += 1) {
      at = { x: from.x + ((x - from.x) * step) / 8, y: from.y + ((y - from.y) * step) / 8 }
      if (session) await touch('touchMove', [at])
      else await page.mouse.move(at.x, at.y)
      await page.waitForTimeout(16)
    }
  }
  return {
    goTo,
    /** Down on the title of a plan, and held there for `hold` ms. */
    async press(id: string, hold = 450) {
      await rowsStill(page)
      const title = rowPart(page, id, '.dash-row-title')
      await title.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
      const box = (await title.boundingBox())!
      at = { x: box.x + Math.min(60, box.width / 2), y: box.y + box.height / 2 }
      if (session) {
        await touch('touchStart', [at])
        await page.waitForTimeout(hold)
      } else {
        await page.mouse.move(at.x, at.y)
        await page.mouse.down()
      }
    },
    /** Up or down to the head of a section, which scrolls into sight at the edge if it must. */
    async toSection(name: string) {
      const target = head(page, name)
      const wait = async (edge: 'top' | 'bottom') => {
        await goTo(at.x, edge === 'top' ? 80 : page.viewportSize()!.height - 6)
        await page.waitForFunction(
          ([wanted, tall]) => {
            const node = [...document.querySelectorAll('.dash-group-toggle')].find((one) => one.textContent?.includes(wanted as string))
            const box = node!.getBoundingClientRect()
            // The last section is as high as the end of the page lets it.
            const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
            return box.top > 150 && (box.bottom < (tall as number) - 90 || atEnd)
          },
          [name, page.viewportSize()!.height],
        )
      }
      let box = (await target.boundingBox())!
      if (box.y + box.height > page.viewportSize()!.height - 80) await wait('bottom')
      else if (box.y < 140) await wait('top')
      // The page may still scroll on the way there.
      for (let tries = 0; tries < 6; tries += 1) {
        box = (await target.boundingBox())!
        await goTo(at.x, box.y + box.height / 2)
        await page.waitForTimeout(50)
        box = (await target.boundingBox())!
        if (at.y > box.y + 4 && at.y < box.y + box.height - 4) return
      }
    },
    async release() {
      if (session) await touch('touchEnd', [])
      else await page.mouse.up()
    },
  }
}

const toast = (page: Page) => page.locator('.dash-toast')
const toasted = (page: Page, text: string) => toast(page).getByText(text, { exact: true }).waitFor()
const noDrag = (page: Page) => page.waitForFunction(() => !document.querySelector('.dash-ghost, .dash-drop, [data-dragged], [data-dragging]'), undefined, { timeout: 5000 })

/** A plan dragged to another section, and to nowhere. The row keeps its look and moves up and down only. */
export async function checkDrag({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  const hand = await pointer(page)

  // The dragged row looks as it does in the list, and stays in its column wherever the pointer goes.
  const row = page.locator('[data-plan="recipe"]')
  await hand.press('recipe')
  const from = (await row.locator('.dash-row-head').boundingBox())!
  const looks = await row.locator('.dash-row-head').innerText()
  await hand.goTo(30, from.y + 60)
  const lifted = page.locator('.dash-ghost .dash-row-head')
  await lifted.waitFor()
  assert.equal(await lifted.innerText(), looks)
  assert.equal(await lifted.locator('.dash-ring, .dash-chevron').count(), 2)
  assert.equal(await row.evaluate((node) => getComputedStyle(node).opacity), '0.35')
  for (const x of [30, 300]) {
    await hand.goTo(x, from.y + 60)
    const box = (await lifted.boundingBox())!
    assert.ok(Math.abs(box.x - from.x) <= 1 && Math.abs(box.width - from.width) <= 1, JSON.stringify([box, from]))
    assert.ok(box.y > from.y + 20)
  }
  await noSideScroll(page)

  // A section under it gets a frame around all of it.
  await hand.toSection('Trail guide')
  await page.waitForFunction(() => {
    const [frame, last] = ['.dash-drop:not([hidden])', '[data-plan="podcast"]'].map((part) => document.querySelector(part)?.getBoundingClientRect())
    return Boolean(frame && last && Math.abs(frame.bottom - last.bottom) <= 2)
  })
  await hand.release()
  await toasted(page, 'Plan moved to “Trail guide”.')
  assert.deepEqual(server.moves.splice(0), [{ ids: ['recipe'], project: 'Trail guide' }])
  assert.deepEqual(await heads(page), ['Trail guide', 'Community garden', 'No project'])
  await noDrag(page)
  assert.equal(await page.locator('.dash-chevron[aria-expanded="true"]').count(), 0)
  assert.match(page.url(), /\/dashboard$/)

  // A collapsed section takes a plan too, and opens. The page scrolls to the last one.
  await head(page, 'No project').click()
  await hand.press('trail')
  await hand.toSection('No project')
  await hand.release()
  await toasted(page, 'Plan moved to “No project”.')
  assert.deepEqual(server.moves.splice(0), [{ ids: ['trail'], project: null }])
  assert.equal(await head(page, 'No project').getAttribute('aria-expanded'), 'true')

  // Its own section leaves it where it is.
  await hand.press('podcast')
  await hand.toSection('Trail guide')
  assert.equal(await page.locator('.dash-drop').isVisible(), false)
  await hand.release()
  await noDrag(page)

  // So does Escape, also when the pointer goes back to the title before it lets go.
  await hand.press('podcast')
  const title = (await rowPart(page, 'podcast', '.dash-row-title').boundingBox())!
  await hand.toSection('Community garden')
  await page.locator('.dash-drop').waitFor()
  await page.keyboard.press('Escape')
  await noDrag(page)
  await hand.goTo(title.x + 20, title.y + 10)
  await hand.release()
  await page.waitForTimeout(100)
  assert.equal(await page.locator('.dash-chevron[aria-expanded="true"]').count(), 0)
  assert.match(page.url(), /\/dashboard$/)
  assert.deepEqual(server.moves, [])

  // A failed move says so and changes nothing.
  server.failing = true
  await hand.press('podcast')
  await hand.toSection('Community garden')
  await hand.release()
  await toasted(page, 'Could not move the plan. Try again.')
  await rowsStill(page)
  assert.deepEqual(await under(page, 'Trail guide'), ['Move the recipe box to the new search index', 'Podcast notes template'])
  server.failing = false

  // A click still does what it did.
  await rowPart(page, 'podcast', '.dash-ring').click()
  await rowsStill(page)
  assert.equal(await chevron(page, 'podcast').getAttribute('aria-expanded'), 'true')

  // The flat list has no sections, so nothing drags there.
  await page.getByRole('button', { name: 'View and search options' }).click()
  await page.getByLabel('Group by project').uncheck()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('.dash-group'))
  await hand.press('podcast')
  await hand.goTo(120, 300)
  await noDrag(page)
  await hand.release()
}

type Item = { name: string; top: number; bottom: number; clip: string }

/**
 * Stops the movement of the list `share` of the way through it, and measures every item there. The
 * list must be moving.
 */
const stopAt = (page: Page, share: number) =>
  page.evaluate((share) => {
    const items = [...document.querySelectorAll<HTMLElement>('.dash-rows > li')]
    const moves = items.flatMap((item) => item.getAnimations())
    if (moves.length === 0) throw new Error('nothing moves')
    for (const move of moves) {
      move.pause()
      move.currentTime = Number(move.effect!.getTiming().duration) * share
    }
    return items.map((item): Item => {
      const box = item.getBoundingClientRect()
      return { name: item.dataset.plan ?? item.dataset.project ?? item.className, top: box.top, bottom: box.bottom, clip: getComputedStyle(item).clipPath }
    })
  }, share)
const goOn = (page: Page) => page.evaluate(() => document.querySelectorAll('.dash-rows > li').forEach((item) => item.getAnimations().forEach((move) => move.play())))
const places = (page: Page) =>
  page.locator('.dash-rows > li').evaluateAll((items) => items.map((item) => ({ name: (item as HTMLElement).dataset.plan ?? (item as HTMLElement).dataset.project ?? item.className, top: item.getBoundingClientRect().top })))
const topOf = (items: Array<{ name: string; top: number }>, name: string) => items.find((item) => item.name === name)!.top
const near = (one: number, other: number, what: string) => assert.ok(Math.abs(one - other) <= 1.5, `${what}: ${one} and ${other}`)

/** A dropped plan glides from the pointer to its new place, before the host answers, and the other rows glide with it. */
export async function checkDropMotion({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  await page.evaluate(() => {
    // Holds the movement at its first frame, however slow the test is.
    new MutationObserver(() => {
      if (!document.querySelector('.dash-list[data-landing]')) return
      for (const item of document.querySelectorAll('.dash-rows > li')) for (const move of item.getAnimations()) move.pause()
    }).observe(document.querySelector('.dash-list')!, { attributes: true, attributeFilter: ['data-landing'] })
  })
  let answer = () => {}
  const asked = new Promise<void>((resolve) => (answer = resolve))
  await page.route('**/projects/plans', async (route) => {
    await asked
    await route.fallback()
  })
  const hand = await pointer(page)
  await hand.press('recipe')
  await hand.toSection('Trail guide')
  await page.locator('.dash-drop').waitFor()
  const lifted = (await page.locator('.dash-ghost').boundingBox())!
  const before = await places(page)
  await hand.release()
  await page.locator('.dash-row[data-landed]').waitFor()

  const start = await stopAt(page, 0)
  assert.deepEqual(server.moves, [], 'the host has not answered')
  near(topOf(start, 'recipe'), lifted.y, 'the plan starts at the pointer')
  for (const name of ['trail', 'podcast', 'community garden', 'bed-0']) near(topOf(start, name), topOf(before, name), name)
  assert.equal(await page.locator('.dash-ghost').count(), 0)
  assert.deepEqual(await under(page, 'Trail guide'), ['Move the recipe box to the new search index', 'Trail map offline mode', 'Podcast notes template'])
  await goOn(page)
  await rowsStill(page)
  assert.equal(await page.locator('[data-landed], [data-landing]').count(), 0)
  assert.equal(await toast(page).innerText(), '')
  const after = await places(page)
  answer()
  await toasted(page, 'Plan moved to “Trail guide”.')
  assert.deepEqual(await places(page), after, 'the answer moves nothing')

  // With reduced motion nothing changes its place on the way.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await hand.press('trail')
  await hand.toSection('Community garden')
  await hand.release()
  await page.locator('.dash-row[data-landed]').waitFor()
  const quiet = await stopAt(page, 0)
  await goOn(page)
  await rowsStill(page)
  for (const { name, top } of await places(page)) near(topOf(quiet, name), top, name)
  await toasted(page, 'Plan moved to “Community garden”.')
}

/** Dropped again before the host answers, a plan stays at its last place, and the host gets the moves in order. */
export async function checkDropTwice({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  const hand = await pointer(page)
  let first = true
  await page.route('**/projects/plans', async (route) => {
    const wait = first ? 3000 : 600
    first = false
    await page.waitForTimeout(wait)
    await route.fallback()
  })
  await hand.press('loose')
  await hand.toSection('Trail guide')
  await hand.release()
  await page.waitForFunction(() => document.querySelector('.dash-row[data-plan="loose"]')?.closest('ul')?.querySelector('.dash-group[data-project=""]') === null)
  await rowsStill(page)
  assert.ok((await under(page, 'Trail guide')).includes('Plan the closing party'))
  await hand.press('loose')
  await hand.toSection('Community garden')
  await hand.release()
  await rowsStill(page)
  assert.deepEqual(server.moves, [])
  await toasted(page, 'Plan moved to “Trail guide”.')
  assert.ok((await under(page, 'Community garden')).includes('Plan the closing party'))
  await toasted(page, 'Plan moved to “Community garden”.')
  assert.ok((await under(page, 'Community garden')).includes('Plan the closing party'))
  assert.deepEqual(server.moves.map((move) => move.project), ['Trail guide', 'Community garden'])
}

/** A section grows and shrinks: an edge uncovers its rows, and what is below moves with that edge. */
export async function checkSectionMotion({ page }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  await rowsStill(page)
  /** A click, and the movement held `share` of the way before a frame passes. */
  const click = async (name: string, share: number) => {
    await page.evaluate(async (name) => {
      ;[...document.querySelectorAll<HTMLElement>('.dash-group-toggle')].find((one) => one.textContent?.includes(name))!.click()
      await new Promise((resolve) => setTimeout(resolve))
      for (const item of document.querySelectorAll('.dash-rows > li')) for (const move of item.getAnimations()) move.pause()
    }, name)
    return stopAt(page, share)
  }
  /** The lowest edge of the rows of "Trail guide" that show. */
  const edge = (items: Item[]) =>
    Math.max(...items.filter((item) => ['trail', 'podcast'].includes(item.name)).map((item) => {
      const cut = Number(/^inset\(\S+ \S+ (-?[\d.]+)px/.exec(item.clip)?.[1] ?? 0)
      return cut >= item.bottom - item.top - 0.1 ? 0 : item.bottom - cut
    }))

  const open = await places(page)
  const start = await click('Trail guide', 0)
  assert.equal(await head(page, 'Trail guide').getAttribute('aria-expanded'), 'false')
  for (const { name, top } of open) near(topOf(start, name), top, name)
  for (const share of [0.05, 0.15, 0.3]) {
    const midway = await stopAt(page, share)
    near(edge(midway), topOf(midway, 'community garden'), `the edge at ${share}`)
    near(topOf(midway, 'trail'), topOf(open, 'trail'), 'its rows stay where they are')
  }
  const last = await stopAt(page, 0.999)
  await goOn(page)
  await rowsStill(page)
  assert.deepEqual(await under(page, 'Trail guide'), [])
  const shut = await places(page)
  for (const { name, top } of shut) near(topOf(last, name), top, name)

  // It opens the same way, and a click midway turns it around.
  const opening = await click('Trail guide', 0)
  for (const { name, top } of shut) near(topOf(opening, name), top, name)
  await stopAt(page, 0.1)
  await goOn(page)
  await head(page, 'Trail guide').dispatchEvent('click')
  assert.equal(await head(page, 'Trail guide').getAttribute('aria-expanded'), 'false')
  await rowsStill(page)
  assert.deepEqual(await places(page), shut)
  await head(page, 'Trail guide').click()
  await rowsStill(page)
  assert.deepEqual(await places(page), open)

  // At the end of the page the window has less to show, and still nothing jumps.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 })
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
  await click('Community garden', 0)
  const low = await stopAt(page, 0.9999)
  await goOn(page)
  await rowsStill(page)
  for (const { name, top } of await places(page)) near(topOf(low, name), top, `${name} at the end of the page`)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await head(page, 'Community garden').click()
  assert.equal((await under(page, 'Community garden')).length, 5)
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.dash-rows > li')].flatMap((item) => item.getAnimations()).length), 0)
}

/** A plan held near the edge of the window scrolls the page to the sections that are out of sight. */
export async function checkDragScroll({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 })
  await page.getByRole('button', { name: 'Show 2 more in Community garden' }).click()
  await rowsStill(page)
  const hand = await pointer(page)
  await hand.press('recipe')
  await hand.goTo(120, 280)
  await hand.goTo(120, 552)
  await page.waitForFunction(() => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2)
  await hand.goTo(120, 80)
  await page.waitForFunction(() => window.scrollY < 2)
  await hand.toSection('Trail guide')
  await hand.release()
  await toasted(page, 'Plan moved to “Trail guide”.')
  assert.equal(server.moves.length, 1)
}

const checks = (page: Page) => page.locator('.dash-check input')
const bar = (page: Page) => page.getByRole('group', { name: 'Selected plans' })
const chosen = (page: Page) => page.locator('.dash-row[data-selected]').evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.plan))

/** Selection from the menu, the keyboard, and the rows; and a move of all selected plans, by the bar and by drag. */
export async function checkSelection({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  await page.getByRole('button', { name: 'View and search options' }).click()
  await page.getByRole('button', { name: 'Select plans' }).click()
  await bar(page).getByText('0 selected').waitFor()
  const move = bar(page).getByRole('button', { name: 'Move to project' })
  assert.equal(await move.isDisabled(), true)
  await noSideScroll(page)

  // The keyboard goes on at the first check, and Space selects.
  await focusOn(page, 'Select Move the recipe box to the new search index')
  await page.keyboard.press('Space')
  await bar(page).getByText('1 selected').waitFor()
  await page.waitForTimeout(50)
  assert.equal(await checks(page).first().isChecked(), true)
  await focusOn(page, 'Select Move the recipe box to the new search index')

  // A click anywhere on a row selects it, on its title and on its check too, and opens nothing.
  await rowPart(page, 'trail', '.dash-row-title').click()
  await rowPart(page, 'loose', '.dash-check input').click()
  await rowPart(page, 'podcast', '.dash-check input').click()
  await rowPart(page, 'podcast', '.dash-row-title').click()
  await bar(page).getByText('3 selected').waitFor()
  await page.waitForTimeout(50)
  assert.deepEqual(await chosen(page), ['recipe', 'trail', 'loose'])
  assert.deepEqual(await checks(page).evaluateAll((nodes) => nodes.filter((node) => (node as HTMLInputElement).checked).length), 3)
  assert.equal(await page.locator('.dash-chevron[aria-expanded="true"]').count(), 0)
  assert.match(page.url(), /\/dashboard$/)

  // A refresh keeps the selection.
  await page.getByRole('button', { name: 'Refresh' }).first().dispatchEvent('click')
  await page.waitForTimeout(300)
  assert.deepEqual(await chosen(page), ['recipe', 'trail', 'loose'])

  // They are in several projects, so none has the mark. A failed move keeps the selection.
  await move.click()
  await dialog(page).waitFor()
  assert.match(await dialog(page).innerText(), /3 plans/)
  assert.equal(await dialog(page).locator('[aria-current="true"]').count(), 0)
  server.failing = true
  await dialog(page).getByRole('button', { name: 'Community garden' }).click()
  assert.equal(await dialog(page).getByRole('alert').innerText(), 'Could not move the plans. Try again.')
  server.failing = false
  await page.keyboard.press('Escape')
  await dialog(page).waitFor({ state: 'hidden' })
  await bar(page).getByText('3 selected').waitFor()
  await move.click()
  await dialog(page).getByRole('button', { name: 'Trail guide' }).click()
  await dialog(page).waitFor({ state: 'hidden' })
  await toasted(page, '3 plans moved to “Trail guide”.')
  await bar(page).waitFor({ state: 'hidden' })
  await page.waitForFunction(() => document.activeElement !== document.body, undefined, { timeout: 5000 })
  assert.equal(await checks(page).count(), 0)
  assert.deepEqual(server.moves.splice(0), [{ ids: ['recipe', 'trail', 'loose'], project: 'Trail guide' }])
  assert.deepEqual(await heads(page), ['Trail guide', 'Community garden'])

  // Only the menu starts it: a finger that holds a row and lets go does not, and neither does Cmd or Ctrl and a click.
  const hand = await pointer(page)
  if (isPhone(page)) {
    await hand.press('loose')
    await page.locator('.dash-ghost').waitFor()
    await hand.release()
    await page.waitForTimeout(100)
    assert.equal(await page.locator('.dash-chevron[aria-expanded="true"]').count(), 0)
  } else {
    await rowPart(page, 'loose', '.dash-ring').click({ modifiers: ['ControlOrMeta'] })
    await rowsStill(page)
    await page.keyboard.press('Escape')
    if ((await chevron(page, 'loose').getAttribute('aria-expanded')) === 'true') await chevron(page, 'loose').click()
    await rowsStill(page)
  }
  await noDrag(page)
  assert.equal(await checks(page).count(), 0)
  assert.equal(await bar(page).isVisible(), false)
  const start = async () => {
    await page.getByRole('button', { name: 'View and search options' }).click()
    await page.getByRole('button', { name: 'Select plans' }).click()
    await bar(page).waitFor()
  }

  // While it is on, the menu does not start it again. Escape ends it.
  await start()
  await page.getByRole('button', { name: 'View and search options' }).click()
  assert.equal(await page.getByRole('button', { name: 'Select plans' }).isDisabled(), true)
  await page.keyboard.press('Escape')
  await page.locator('#dash-options').waitFor({ state: 'hidden' })
  await page.keyboard.press('Escape')
  await bar(page).waitFor({ state: 'hidden' })
  await focusOn(page, 'View and search options')

  // The bar fits on a narrow phone.
  await start()
  await rowPart(page, 'loose', '.dash-check input').click()
  await rowPart(page, 'podcast', '.dash-check input').click()
  await bar(page).getByText('2 selected').waitFor()
  if (isPhone(page)) {
    await page.setViewportSize({ width: 320, height: 700 })
    const [count, cancel] = [await bar(page).locator('p').evaluate((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return range.getBoundingClientRect().right
    }), (await bar(page).getByRole('button', { name: 'Cancel' }).boundingBox())!]
    assert.ok(count <= cancel.x, `${count} ${cancel.x}`)
    await noSideScroll(page)
    await page.setViewportSize({ width: 390, height: 844 })
  }

  // A slip inside the row itself moves nothing.
  await hand.press('podcast')
  const slip = (await rowPart(page, 'podcast', '.dash-row-title').boundingBox())!
  await hand.goTo(slip.x + 20, slip.y + slip.height / 2 + 12)
  assert.equal(await page.locator('.dash-drop').isVisible(), false)
  await hand.release()
  await noDrag(page)
  assert.deepEqual(server.moves, [])

  // Another plan goes alone and leaves the selection. A drag of one selected plan takes all of them.
  await hand.press('podcast')
  await hand.goTo(120, 300)
  await page.locator('.dash-ghost-count').waitFor()
  assert.equal(await page.locator('.dash-ghost-count').innerText(), '2')
  assert.equal(await page.locator('.dash-ghost .dash-check').count(), 1)
  assert.equal(await page.locator('[data-dragged]').count(), 2)
  await page.keyboard.press('Escape')
  await hand.release()
  await hand.press('bed-0')
  await hand.toSection('Trail guide')
  await hand.release()
  await toasted(page, 'Plan moved to “Trail guide”.')
  assert.deepEqual((await chosen(page)).sort(), ['loose', 'podcast'])
  await hand.press('podcast')
  await hand.toSection('Community garden')
  await hand.release()
  await toasted(page, '2 plans moved to “Community garden”.')
  await bar(page).waitFor({ state: 'hidden' })
  assert.deepEqual(server.moves.map((made) => [made.ids, made.project]), [[['bed-0'], 'Trail guide'], [['loose', 'podcast'], 'Community garden']])
}

/** A project made before a plan uses it: its section, a plan that comes and goes, a rename, and a removal. */
export async function checkNewProject({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  await openList(page)
  await anyDialog(page).getByRole('button', { name: 'New project' }).click()
  const create = page.getByRole('dialog', { name: 'New project' })
  await create.waitFor()
  await checkShape(page)
  await noSideScroll(page)
  const name = create.getByLabel('Name', { exact: true })
  const save = create.getByRole('button', { name: 'Create' })
  await name.fill('   ')
  assert.equal(await save.isDisabled(), true)
  await name.fill('trail GUIDE')
  await save.click()
  assert.equal(await create.getByRole('alert').innerText(), 'This project already exists.')
  await name.fill('No project')
  await save.click()
  await create.getByText('A project cannot have this name.').waitFor()
  server.failing = true
  await name.fill('  Winter   market ')
  assert.equal(await create.getByRole('alert').count(), 0)
  await save.click()
  await create.getByText('Could not create the project. Try again.').waitFor()
  server.failing = false
  await name.press('Enter')
  await page.getByRole('dialog', { name: 'Projects' }).waitFor()
  assert.deepEqual(server.created, ['Winter market'])
  assert.equal(await listed(page).filter({ hasText: 'Winter market' }).locator('small').innerText(), 'No plans yet')
  await anyDialog(page).getByRole('button', { name: 'Close' }).click()
  await closed(page)

  // Its section is above "No project" on All only, also after a reload.
  await head(page, 'Winter market').waitFor()
  assert.deepEqual(await heads(page), ['Recipe box', 'Trail guide', 'Community garden', 'Winter market', 'No project'])
  await page.reload()
  await head(page, 'Winter market').waitFor()
  await rowsStill(page)
  assert.match(await page.locator('.dash-group-empty').innerText(), /^No plans yet\. /)
  await page.locator('.dash-tabs [data-filter="finished"]').click()
  await page.waitForFunction(() => document.querySelectorAll('.dash-group').length === 1)
  await page.locator('.dash-tabs [data-filter="all"]').click()
  await head(page, 'Winter market').waitFor()

  // Collapsed and open again.
  await head(page, 'Winter market').click()
  await page.locator('.dash-group-empty').waitFor({ state: 'detached' })
  await head(page, 'Winter market').click()

  // A plan dropped on its text goes in. When the plan leaves, the project stays.
  const hand = await pointer(page)
  await hand.press('loose')
  await hand.toSection('Winter market')
  await hand.release()
  await toasted(page, 'Plan moved to “Winter market”.')
  assert.deepEqual(await under(page, 'Winter market'), ['Plan the closing party'])
  assert.equal(await page.locator('.dash-group-empty').count(), 0)
  await hand.press('loose')
  await hand.toSection('Trail guide')
  await hand.release()
  await page.locator('.dash-group-empty').waitFor()
  assert.deepEqual(server.moves.map((move) => move.project), ['Winter market', 'Trail guide'])

  // Rename and remove, from its menu.
  await page.getByRole('button', { name: 'Menu for Winter market' }).click()
  await page.getByRole('menuitem', { name: 'Edit project' }).click()
  await anyDialog(page).getByLabel('Name', { exact: true }).fill('Spring market')
  await page.keyboard.press('Enter')
  await closed(page)
  await head(page, 'Spring market').waitFor()
  assert.deepEqual(server.created, ['Spring market'])
  await page.getByRole('button', { name: 'Menu for Spring market' }).click()
  await page.getByRole('menuitem', { name: 'Remove project' }).click()
  await anyDialog(page).getByText('It has no plans.').waitFor()
  await anyDialog(page).getByRole('button', { name: 'Remove' }).click()
  await closed(page)
  await head(page, 'Spring market').waitFor({ state: 'detached' })
  assert.deepEqual(server.created, [])
}

/** New rows that arrive while a plan is pressed wait, so the press still drags that plan, or still clicks it. */
export async function checkPressDuringRefresh({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  const hand = await pointer(page)
  const refresh = async (title: string) => {
    Object.assign(server.rows.find((row) => row.id === 'recipe')!, { title })
    const answered = page.waitForResponse((response) => /\/api\/progress|\/account\/changes/.test(response.url()))
    await page.getByRole('button', { name: 'Refresh' }).first().dispatchEvent('click')
    await answered
    await page.waitForTimeout(80)
  }
  const title = rowPart(page, 'recipe', '.dash-row-title')
  await hand.press('recipe', 0)
  await refresh('Recipe box, first')
  assert.equal(await title.innerText(), 'Move the recipe box to the new search index')
  await page.waitForTimeout(400)
  await hand.toSection('Trail guide')
  await hand.release()
  await toasted(page, 'Plan moved to “Trail guide”.')
  await title.getByText('Recipe box, first').waitFor()
  assert.equal(server.moves.length, 1)

  if (isPhone(page)) return
  await rowsStill(page)
  const ring = (await rowPart(page, 'recipe', '.dash-ring').boundingBox())!
  await page.mouse.move(ring.x + 10, ring.y + 20)
  await page.mouse.down()
  await refresh('Recipe box, second')
  await page.mouse.up()
  await title.getByText('Recipe box, second').waitFor()
  await rowsStill(page)
  assert.equal(await chevron(page, 'recipe').getAttribute('aria-expanded'), 'true')
}

/** On a phone a swipe over the plans scrolls the page and drags nothing, and a tap still opens a row. */
export async function checkSwipeScrolls({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  await page.setViewportSize({ width: 390, height: 560 })
  const hand = await pointer(page)
  const before = await page.evaluate(() => window.scrollY)
  await hand.press('recipe', 0)
  await hand.goTo(100, 100)
  await noDrag(page)
  await hand.release()
  await page.waitForFunction((from) => window.scrollY > from + 40, before)
  assert.equal(await page.locator('.dash-chevron[aria-expanded="true"]').count(), 0)
  assert.equal(await bar(page).isVisible(), false)

  assert.deepEqual(server.moves, [])
}

const tile = (page: Page, name: string) => page.locator('.dash-group', { hasText: name }).locator('.project-tile')
const color = (page: Page, name: string) => tile(page, name).getAttribute('data-color')
const icon = (page: Page, name: string) => tile(page, name).locator('svg').getAttribute('class')

/** The icon in a section opens the colors and icons, and each choice is saved at once. */
export async function checkLookButton({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  assert.equal(await color(page, 'Trail guide'), 'gray')
  const button = page.getByRole('button', { name: 'Color and icon of Trail guide' })
  const box = await button.boundingBox()
  assert.ok(box && box.width >= 44 && box.height >= 44)
  await button.click()
  const picker = page.locator('.look-picker')
  await picker.waitFor()
  // The press did not fold the section.
  assert.equal(await head(page, 'Trail guide').getAttribute('aria-expanded'), 'true')
  if (isPhone(page)) await checkShape(page)
  await noSideScroll(page)
  assert.equal(await picker.locator('.look-icon').count(), 126)

  await picker.getByRole('button', { name: 'Purple', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('[data-project="trail guide"] .project-tile')?.getAttribute('data-color') === 'purple')
  await picker.getByRole('searchbox', { name: 'Search icons' }).fill('zzz')
  await picker.getByText('No icon has this name.').waitFor()
  await picker.getByRole('searchbox', { name: 'Search icons' }).fill('travel map')
  assert.equal(await picker.locator('.look-icon').count(), 1)
  await picker.getByRole('button', { name: 'Map', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('[data-project="trail guide"] .project-tile svg')?.classList.contains('lucide-map'))
  await until(() => server.lookChanges.length === 2)
  assert.deepEqual(server.looks, { 'trail guide': { color: 'purple', icon: 'map' } })

  // The arrow keys go over the icons without a choice.
  await picker.getByRole('searchbox', { name: 'Search icons' }).fill('')
  await picker.getByRole('button', { name: 'Map', exact: true }).focus()
  await page.keyboard.press('ArrowDown')
  await focusOn(page, 'Tent')
  assert.equal(server.lookChanges.length, 2)
  // Tab leaves the colors from the one with the focus, not from the chosen one after it.
  await picker.getByRole('button', { name: 'Purple', exact: true }).focus()
  await page.keyboard.press('ArrowLeft')
  await focusOn(page, 'Blue')
  await page.keyboard.press('Tab')
  await focusOn(page, 'Search icons')

  // A choice the server refuses goes back.
  server.failing = true
  await picker.getByRole('button', { name: 'Red', exact: true }).click()
  await toasted(page, 'Could not save the color and icon. Try again.')
  await page.waitForFunction(() => document.querySelector('[data-project="trail guide"] .project-tile')?.getAttribute('data-color') === 'purple')
  // The drawer covers the page's message, so it has its own.
  if (isPhone(page)) await anyDialog(page).getByRole('alert').getByText('Could not save the color and icon. Try again.').waitFor()
  server.failing = false
  await picker.getByRole('button', { name: 'Blue', exact: true }).click()
  await until(() => server.looks['trail guide']?.color === 'blue')
  if (isPhone(page)) assert.equal(await anyDialog(page).getByRole('alert').count(), 0)
  if (isPhone(page)) await page.getByRole('button', { name: 'Done' }).click()
  else await page.keyboard.press('Escape')
  await picker.waitFor({ state: 'detached' })
  await focusOn(page, 'Color and icon of Trail guide')
}

/** The dialog saves a look with or without a new name, and a new project starts with one. */
export async function checkLookDialog({ page, server }: ProjectHost) {
  await head(page, 'Recipe box').waitFor()
  const edit = async (name: string) => {
    await page.getByRole('button', { name: `Menu for ${name}` }).click()
    await page.getByRole('menuitem', { name: 'Edit project' }).click()
    await anyDialog(page).waitFor()
  }
  const press = (name: string) => anyDialog(page).getByRole('button', { name, exact: true }).click()
  await edit('Recipe box')
  await press('Orange')
  await press('Pizza')
  assert.deepEqual(server.lookChanges, [])
  await press('Save')
  await closed(page)
  assert.equal(await color(page, 'Recipe box'), 'orange')
  assert.deepEqual([server.changes, server.looks], [[], { 'recipe box': { color: 'orange', icon: 'pizza' } }])

  await edit('Recipe box')
  assert.equal(await anyDialog(page).getByRole('button', { name: 'Save' }).isDisabled(), true)
  await anyDialog(page).getByLabel('Name', { exact: true }).fill('Cook book')
  await press('Pink')
  await press('Save')
  await closed(page)
  await head(page, 'Cook book').waitFor()
  assert.equal(await color(page, 'Cook book'), 'pink')
  assert.match((await icon(page, 'Cook book')) ?? '', /lucide-pizza/)
  assert.deepEqual(server.looks, { 'cook book': { color: 'pink', icon: 'pizza' } })

  await openList(page)
  await press('New project')
  await anyDialog(page).getByLabel('Name', { exact: true }).fill('Winter market')
  await press('Blue')
  await press('Create')
  await listed(page).filter({ hasText: 'Winter market' }).waitFor()
  assert.equal(await listed(page).filter({ hasText: 'Winter market' }).locator('.project-tile').getAttribute('data-color'), 'blue')
  assert.deepEqual(server.looks['winter market'], { color: 'blue', icon: 'folder' })
}

/** Choices that are still on their way, or were made on another page, are not lost to the dialog. */
export async function checkLookOrder({ page, server }: ProjectHost) {
  await head(page, 'Recipe box').waitFor()
  // A choice in a section takes a moment to reach the server.
  await page.route('**/projects', async (route) => {
    const body = route.request().postData() ?? ''
    if (body.includes('look') && !body.includes('name')) await new Promise((resolve) => setTimeout(resolve, 900))
    await route.fallback()
  })
  const choose = async (project: string, color: string) => {
    await page.getByRole('button', { name: `Color and icon of ${project}` }).click()
    await page.locator('.look-picker').getByRole('button', { name: color, exact: true }).click()
    if (isPhone(page)) await page.getByRole('button', { name: 'Done' }).click()
    else await page.keyboard.press('Escape')
    await page.locator('.look-picker').waitFor({ state: 'detached' })
  }
  const edit = async (project: string) => {
    await page.getByRole('button', { name: `Menu for ${project}` }).click()
    await page.getByRole('menuitem', { name: 'Edit project' }).click()
    await anyDialog(page).waitFor()
  }
  const press = (name: string) => anyDialog(page).getByRole('button', { name, exact: true }).click()

  // The newer choice is the one that stays.
  await choose('Recipe box', 'Red')
  await edit('Recipe box')
  await press('Blue')
  await press('Save')
  await closed(page)
  assert.equal(server.looks['recipe box']?.color, 'blue')
  assert.equal(await color(page, 'Recipe box'), 'blue')

  // A rename takes a choice along that was still on its way.
  await choose('Recipe box', 'Purple')
  await edit('Recipe box')
  await anyDialog(page).getByLabel('Name', { exact: true }).fill('Cook book')
  await press('Save')
  await closed(page)
  assert.deepEqual(server.looks, { 'cook book': { color: 'purple', icon: 'folder' } })
  assert.equal(await color(page, 'Cook book'), 'purple')

  // Another page changes the look while the dialog is open. A rename here does not bring the old one back.
  await edit('Cook book')
  server.looks = { 'cook book': { color: 'green', icon: 'leaf' }, 'trail guide': { color: 'pink', icon: 'map' } }
  await page.getByRole('button', { name: 'Refresh', includeHidden: true }).first().dispatchEvent('click')
  await anyDialog(page).locator('.look-name .project-tile[data-color="green"]').waitFor()
  await anyDialog(page).getByLabel('Name', { exact: true }).fill('Recipes')
  await press('Save')
  await closed(page)
  assert.deepEqual(server.looks.recipes, { color: 'green', icon: 'leaf' })

  // In a merge the other project keeps its look, so the dialog shows that one and has nothing to pick.
  await edit('Recipes')
  await press('Red')
  await anyDialog(page).getByLabel('Name', { exact: true }).fill('Trail guide')
  await anyDialog(page).getByRole('button', { name: 'Merge' }).waitFor()
  assert.equal(await page.locator('.look-picker').count(), 0)
  assert.equal(await anyDialog(page).locator('.look-name .project-tile').getAttribute('data-color'), 'pink')
  await press('Merge')
  await closed(page)
  assert.deepEqual(server.looks, { 'trail guide': { color: 'pink', icon: 'map' } })
}

async function until(done: () => boolean) {
  for (let tries = 0; !done() && tries < 100; tries += 1) await new Promise((resolve) => setTimeout(resolve, 30))
  assert.ok(done())
}
