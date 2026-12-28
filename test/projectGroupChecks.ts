import assert from 'node:assert/strict'
import type { Page } from 'playwright'
import { listProjects, planProjectChange, projectChange, type ProjectChange } from '../src/planProject.ts'
import { chevron, rowPart, rowsStill } from './planRowChecks.ts'

const HOUR = 3_600_000

/**
 * The project sections, checked the same way on the local dashboard (test/dashboardList.test.ts) and
 * the hosted one (e2e/hosted-dashboard-rows.spec.ts). The page must list the plans of `projectPlans`,
 * and answer a move by changing the plan's project, or with an error while `failing` is set. It
 * answers the list of projects and its changes with `answerProjects`.
 */
export type ProjectHost = {
  page: Page
  moves: Array<{ id: string; project: string | null }>
  failing: (on: boolean) => void
  changes: ProjectChange[]
}

type ProjectRow = Record<string, unknown> & { id: string }

/** The list of projects, or a change of one, as both servers answer it for these rows. */
export function answerProjects(rows: ProjectRow[], changes: ProjectChange[], method: string, body: unknown): { status: number; json: unknown } {
  const list = listProjects(rows.map((row) => ({ id: row.id, project: (row.project as string | null | undefined) ?? null, usedAt: row.heartbeatAt as number })))
  if (method === 'GET') return { status: 200, json: list }
  changes.push(body as ProjectChange)
  const change = projectChange(body)
  if ('error' in change) return { status: 400, json: change }
  const planned = planProjectChange(change, list.projects, new Map())
  if (planned.status === 'missing') return { status: 404, json: { error: 'Not found' } }
  if (planned.status === 'taken') return { status: 409, json: { error: 'Taken', name: planned.name } }
  const moved = rows.filter((row) => typeof row.project === 'string' && row.project.toLowerCase() === planned.key)
  for (const row of moved) row.project = planned.choice || null
  return { status: 200, json: { ok: true, name: planned.choice || null, plans: moved.length } }
}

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

/** The open dialog: native on the local dashboard, Base UI's on the hosted one. */
const OPEN_DIALOG = 'dialog[open], .sheet-popup, .plan-alert-content:not(dialog), .settings-dialog'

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
export async function checkMove({ page, moves, failing }: ProjectHost) {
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
  assert.deepEqual(moves, [])

  // A failed move says so and keeps the dialog.
  failing(true)
  await button.click()
  await dialog(page).getByRole('button', { name: 'Trail guide' }).click()
  await dialog(page).getByRole('alert').waitFor()
  assert.equal(await dialog(page).getByRole('alert').innerText(), 'Could not move the plan. Try again.')
  failing(false)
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
  assert.deepEqual(moves.map((move) => [move.id, move.project]), [['recipe', 'Trail guide'], ['recipe', 'Cook book'], ['recipe', null]])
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
export async function checkManageList({ page, changes, failing }: ProjectHost) {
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
  failing(true)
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
  failing(false)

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
  await focusOn(page, 'Filter and search options')
  assert.deepEqual(await heads(page), ['Trail guide', 'No project'])
  assert.deepEqual(
    changes.map((change) => [change.project, change.name, change.merge]),
    [['Recipe box', 'Trail\u200b guide', false], ['Recipe box', 'Cook book', false], ['Cook book', 'Cookbook', false], ['Cookbook', 'Cook book', false], ['Cook book', 'trail GUIDE', true], ['Community garden', null, false]],
  )
}

/** The menu on a section: its keyboard, a rename, a removal, and where the focus goes. */
export async function checkSectionMenu({ page, changes }: ProjectHost) {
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
  assert.deepEqual(changes.map((change) => change.name), ['Trail maps', null])
}

/** On a phone a swipe down closes the drawer. A short one does not, and a scrolled list scrolls. */
export async function checkSwipe({ page, changes, moves }: ProjectHost) {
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
  assert.deepEqual([moves, changes], [[], []])
}
