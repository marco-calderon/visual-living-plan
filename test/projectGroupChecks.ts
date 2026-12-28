import assert from 'node:assert/strict'
import type { Page } from 'playwright'
import { findProject, listProjects, newProject, planProjectChange, plansMove, projectChange, type ProjectChange } from '../src/planProject.ts'
import { chevron, rowPart, rowsStill } from './planRowChecks.ts'

const HOUR = 3_600_000

type ProjectRow = Record<string, unknown> & { id: string }

/** The projects of these rows, as both servers keep and answer them. */
export class ProjectAnswers {
  moves: Array<{ ids: string[]; project: string | null }> = []
  changes: ProjectChange[] = []
  /** Projects made on the page. They stay without a plan. */
  created: string[] = []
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
      return { status: 201, json: { ok: true, name: made.name } }
    }
    this.changes.push(body as ProjectChange)
    const change = projectChange(body)
    if ('error' in change) return { status: 400, json: change }
    const planned = planProjectChange(change, list.projects, new Map(), this.created)
    if (planned.status === 'missing') return { status: 404, json: { error: 'Not found' } }
    if (planned.status === 'taken') return { status: 409, json: { error: 'Taken', name: planned.name } }
    this.created = planned.created
    const moved = this.rows.filter((row) => typeof row.project === 'string' && row.project.toLowerCase() === planned.key)
    for (const row of moved) row.project = planned.choice || null
    return { status: 200, json: { ok: true, name: planned.choice || null, plans: moved.length } }
  }
}

/**
 * The project sections, checked the same way on the local dashboard (test/dashboardList.test.ts) and
 * the hosted one (e2e/hosted-dashboard-rows.spec.ts). The page must list the plans of `projectPlans`,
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

const heads = (page: Page) => page.locator('.dash-group-name').allTextContents()
const head = (page: Page, name: string) => page.locator('.dash-group-toggle', { hasText: name })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Move to project' })

/** Waits until the dialog has stopped moving. */
async function dialogStill(page: Page) {
  await page.waitForFunction(() => {
    const open = [...document.querySelectorAll<HTMLElement>('dialog[open], .sheet-popup')]
    return open.length === 1 && !open[0]!.hasAttribute('data-starting-style') && open[0]!.getAnimations().length === 0
  })
}

const isPhone = (page: Page) => page.viewportSize()!.width <= 720

/** A window in the middle on a computer. On a phone a drawer, as wide as the screen and at its bottom edge. */
async function checkShape(page: Page) {
  await dialogStill(page)
  const view = page.viewportSize()!
  const box = await page.evaluate(() => document.querySelector('dialog[open], .sheet-popup')!.getBoundingClientRect().toJSON())
  if (isPhone(page)) {
    assert.deepEqual([box.left, box.width], [0, view.width])
    // Base UI's drawer goes on below the edge of the screen.
    assert.ok(box.top >= 40 && box.bottom >= view.height - 1, JSON.stringify(box))
  } else {
    assert.ok(Math.abs(box.left + box.width / 2 - view.width / 2) <= 1 && Math.abs(box.top + box.height / 2 - view.height / 2) <= 1, JSON.stringify(box))
  }
}

/** One finger down on the drawer, from its handle or from a point below it. */
async function swipeDown(page: Page, distance: number, below = 8) {
  await dialogStill(page)
  const top = await page.evaluate(() => document.querySelector('dialog[open], .sheet-popup')!.getBoundingClientRect().top)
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
  assert.deepEqual(await under(page, 'Recipe box'), [])
  assert.equal(await page.evaluate(() => document.activeElement?.querySelector('.dash-group-name')?.textContent), 'Recipe box')

  // A tab keeps only the sections with plans in it.
  await page.locator('.dash-tabs .dash-tab', { hasText: 'Finished' }).click()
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
  const options = page.getByRole('button', { name: 'Filter and search options' })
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
  await page.getByRole('button', { name: 'Filter and search options' }).click()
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
  const rename = edit.getByRole('button', { name: 'Rename' })
  assert.equal(await name.inputValue(), 'Recipe box')
  assert.equal(await name.evaluate((node) => node === document.activeElement), !isPhone(page))
  assert.equal(await rename.isDisabled(), true)
  assert.match(await edit.innerText(), /Recipe box, 1 plan\n[^]*New plans that agents name “Recipe box” also go to the new name\./)
  server.failing = true
  await name.fill('Cook book')
  await rename.click()
  assert.equal(await edit.getByRole('alert').innerText(), 'Could not rename the project. Try again.')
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
  await focusOn(page, 'Filter and search options')
  assert.deepEqual(await heads(page), ['Trail guide', 'No project'])
  assert.deepEqual(
    server.changes.map((change) => [change.project, change.name, change.merge]),
    [['Recipe box', 'Trail\u200b guide', false], ['Recipe box', 'Cook book', false], ['Cook book', 'trail GUIDE', true], ['Community garden', null, false]],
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
  await page.waitForFunction(() => document.activeElement?.textContent?.trim() === 'Rename project')
  await page.keyboard.press('ArrowDown')
  await focusOn(page, 'Remove project')
  await page.keyboard.press('Escape')
  await menu.waitFor({ state: 'hidden' })
  await focusOn(page, 'Menu for Trail guide')

  // Rename closes the dialog when it is done, and the focus goes to the section under its new name.
  await menuButton('Trail guide').click()
  await menu.getByRole('menuitem', { name: 'Rename project' }).click()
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
  await focusOn(page, 'Filter and search options')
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
  await focusOn(page, 'Filter and search options')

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
    /** To the middle of an element, once it stands still. */
    async over(selector: string, text?: string) {
      const target = page.locator(selector, text ? { hasText: text } : {}).first()
      await target.waitFor()
      await page.waitForFunction(() => document.querySelector('.dash-tray')?.getAnimations().length === 0)
      const box = (await target.boundingBox())!
      await goTo(box.x + box.width / 2, box.y + box.height / 2)
    },
    async release() {
      if (session) await touch('touchEnd', [])
      else await page.mouse.up()
    },
  }
}

const toast = (page: Page) => page.locator('.dash-toast')
const toasted = (page: Page, text: string) => toast(page).getByText(text, { exact: true }).waitFor()
const places = (page: Page) => page.locator('.dash-tray-place').allInnerTexts()
const noDrag = async (page: Page) => assert.equal(await page.locator('.dash-ghost, .dash-tray, .dash-drop, [data-dragged], [data-dragging]').count(), 0)

/** A plan dragged to a section, to the tray, to a new project, and to nowhere. */
export async function checkDrag({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  const hand = await pointer(page)

  // Onto a section, which gets a frame. The tray has every other project.
  await hand.press('recipe')
  await hand.goTo(120, 400)
  await page.locator('.dash-tray').waitFor()
  assert.equal(await page.locator('.dash-ghost').innerText(), 'Move the recipe box to the new search index')
  assert.equal(await page.locator('[data-dragged]').evaluate((row) => getComputedStyle(row).opacity), '0.35')
  assert.deepEqual(await places(page), ['Community garden', 'Trail guide', 'No project', 'New project'])
  await noSideScroll(page)
  await hand.over('.dash-group-toggle', 'Trail guide')
  await page.locator('.dash-drop').waitFor()
  // Around all of the section.
  await page.waitForFunction(() => {
    const [frame, last] = ['.dash-drop', '[data-plan="podcast"]'].map((part) => document.querySelector(part)!.getBoundingClientRect())
    return Math.abs(frame!.bottom - last!.bottom) <= 2
  })
  await hand.release()
  await toasted(page, 'Plan moved to “Trail guide”.')
  assert.deepEqual(server.moves.splice(0), [{ ids: ['recipe'], project: 'Trail guide' }])
  assert.deepEqual(await heads(page), ['Trail guide', 'Community garden', 'No project'])
  await noDrag(page)
  assert.equal(await page.locator('.dash-chevron[aria-expanded="true"]').count(), 0)
  assert.match(page.url(), /\/dashboard$/)

  // Onto the tray.
  await hand.press('trail')
  await hand.goTo(120, 400)
  await hand.over('.dash-tray-place', 'No project')
  assert.equal(await page.locator('.dash-tray-place[data-over]').innerText(), 'No project')
  await hand.release()
  await toasted(page, 'Plan moved to “No project”.')
  assert.deepEqual(server.moves.splice(0), [{ ids: ['trail'], project: null }])

  // Its own section, and Escape or the title bar, leave it where it is.
  await hand.press('podcast')
  await hand.goTo(120, 400)
  await hand.over('.dash-group-toggle', 'Trail guide')
  assert.equal(await page.locator('.dash-drop').isVisible(), false)
  await hand.release()
  await noDrag(page)
  await hand.press('podcast')
  await hand.goTo(120, 400)
  await hand.over('.dash-tray-place', 'Community garden')
  await page.keyboard.press('Escape')
  await noDrag(page)
  await hand.release()
  assert.deepEqual(server.moves, [])

  // A failed move says so and changes nothing.
  server.failing = true
  await hand.press('podcast')
  await hand.goTo(120, 400)
  await hand.over('.dash-tray-place', 'Community garden')
  await hand.release()
  await toasted(page, 'Could not move the plan. Try again.')
  assert.deepEqual(await under(page, 'Trail guide'), ['Move the recipe box to the new search index', 'Podcast notes template'])
  server.failing = false

  // "New project" asks for the name.
  await hand.press('podcast')
  await hand.goTo(120, 400)
  await hand.over('.dash-tray-place[data-new]')
  await hand.release()
  await dialog(page).waitFor()
  await page.waitForFunction(() => document.activeElement?.matches('[role="dialog"] input, dialog input'))
  await page.keyboard.type('Radio')
  await page.keyboard.press('Enter')
  await dialog(page).waitFor({ state: 'hidden' })
  await toasted(page, 'Plan moved to “Radio”.')
  await head(page, 'Radio').waitFor()
  assert.deepEqual(server.moves, [{ ids: ['podcast'], project: 'Radio' }])

  // A click still does what it did.
  await rowPart(page, 'podcast', '.dash-ring').click()
  await rowsStill(page)
  assert.equal(await chevron(page, 'podcast').getAttribute('aria-expanded'), 'true')
}

/** A plan held near the edge of the window scrolls the page to the sections that are out of sight. */
export async function checkDragScroll({ page, server }: ProjectHost) {
  await head(page, 'Trail guide').waitFor()
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 560 })
  await page.getByRole('button', { name: 'Show 2 more in Community garden' }).click()
  await rowsStill(page)
  const hand = await pointer(page)
  await hand.press('recipe')
  await hand.goTo(120, 250)
  const tray = (await page.locator('.dash-tray').boundingBox())!
  const before = await page.evaluate(() => window.scrollY)
  await hand.goTo(120, tray.y - 20)
  await page.waitForFunction((from) => window.scrollY > from + 100, before)
  await page.waitForFunction(() => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2)
  await hand.goTo(120, 200)
  await hand.goTo(120, 90)
  await page.waitForFunction(() => window.scrollY < 40)
  await hand.over('.dash-tray-place', 'Trail guide')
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
  await page.getByRole('button', { name: 'Filter and search options' }).click()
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
  assert.equal(await checks(page).count(), 0)
  assert.deepEqual(server.moves.splice(0), [{ ids: ['recipe', 'trail', 'loose'], project: 'Trail guide' }])
  assert.deepEqual(await heads(page), ['Trail guide', 'Community garden'])

  // Cmd or Ctrl and a click starts it on a computer, a held finger on a phone. Escape ends it.
  const hand = await pointer(page)
  const start = async (id: string) => {
    if (isPhone(page)) {
      await hand.press(id)
      await page.locator('.dash-ghost').waitFor()
      await hand.release()
    } else await rowPart(page, id, '.dash-ring').click({ modifiers: ['ControlOrMeta'] })
    await bar(page).getByText('1 selected').waitFor()
    assert.deepEqual(await chosen(page), [id])
  }
  await start('loose')
  await noDrag(page)
  await page.keyboard.press('Escape')
  await bar(page).waitFor({ state: 'hidden' })
  await focusOn(page, 'Filter and search options')

  // A drag of one selected plan takes all of them. Another plan goes alone and leaves the selection.
  await start('loose')
  await rowPart(page, 'podcast', '.dash-check input').click()
  await bar(page).getByText('2 selected').waitFor()
  await hand.press('bed-0')
  await hand.goTo(120, 400)
  await hand.over('.dash-tray-place', 'No project')
  await hand.release()
  await toasted(page, 'Plan moved to “No project”.')
  assert.deepEqual(await chosen(page), ['loose', 'podcast'])
  await hand.press('podcast')
  await hand.goTo(120, 400)
  assert.equal(await page.locator('.dash-ghost').innerText(), '2\n2 plans')
  assert.equal(await page.locator('[data-dragged]').count(), 2)
  await hand.over('.dash-tray-place', 'Community garden')
  await hand.release()
  await toasted(page, '2 plans moved to “Community garden”.')
  await bar(page).waitFor({ state: 'hidden' })
  assert.deepEqual(server.moves.map((made) => [made.ids, made.project]), [[['bed-0'], null], [['loose', 'podcast'], 'Community garden']])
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
  await page.locator('.dash-tabs .dash-tab', { hasText: 'Finished' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.dash-group').length === 1)
  await page.locator('.dash-tabs .dash-tab', { hasText: 'All' }).click()
  await head(page, 'Winter market').waitFor()

  // Collapsed and open again.
  await head(page, 'Winter market').click()
  await page.locator('.dash-group-empty').waitFor({ state: 'detached' })
  await head(page, 'Winter market').click()

  // A plan dropped on its text goes in. When the plan leaves, the project stays.
  const hand = await pointer(page)
  await hand.press('loose')
  await hand.goTo(120, 300)
  await hand.over('.dash-tray-place', 'Winter market')
  await hand.release()
  await toasted(page, 'Plan moved to “Winter market”.')
  assert.deepEqual(await under(page, 'Winter market'), ['Plan the closing party'])
  assert.equal(await page.locator('.dash-group-empty').count(), 0)
  await hand.press('loose')
  await hand.goTo(120, 300)
  await hand.over('.dash-tray-place', 'Trail guide')
  await hand.release()
  await page.locator('.dash-group-empty').waitFor()
  assert.deepEqual(server.moves.map((move) => move.project), ['Winter market', 'Trail guide'])

  // Rename and remove, from its menu.
  await page.getByRole('button', { name: 'Menu for Winter market' }).click()
  await page.getByRole('menuitem', { name: 'Rename project' }).click()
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

  // Held where the tray comes up: the small move of a finger must not drop the plan on it.
  await rowPart(page, 'loose', '.dash-row-title').evaluate((node) => node.scrollIntoView({ block: 'end', behavior: 'instant' }))
  const box = (await rowPart(page, 'loose', '.dash-row-title').boundingBox())!
  const session = await page.context().newCDPSession(page)
  const at = (y: number) => ({ touchPoints: [{ x: 60, y: box.y + box.height / 2 + y }] })
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', ...at(0) })
  await page.waitForTimeout(450)
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', ...at(-12) })
  await page.waitForTimeout(300)
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForTimeout(200)
  await noDrag(page)
  assert.deepEqual(server.moves, [])
}
