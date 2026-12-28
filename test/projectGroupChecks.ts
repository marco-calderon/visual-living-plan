import assert from 'node:assert/strict'
import type { Page } from 'playwright'
import { chevron, rowPart, rowsStill } from './planRowChecks.ts'

const HOUR = 3_600_000

/**
 * The project sections, checked the same way on the local dashboard (test/dashboardList.test.ts) and
 * the hosted one (e2e/hosted-dashboard-rows.spec.ts). The page must list the plans of `projectPlans`,
 * and answer a move by changing the plan's project, or with an error while `failing` is set.
 */
export type ProjectHost = {
  page: Page
  moves: Array<{ id: string; project: string | null }>
  failing: (on: boolean) => void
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
  const frame = await dialog(page).boundingBox()
  const view = page.viewportSize()
  assert.ok(frame && view && frame.x >= 0 && frame.x + frame.width <= view.width && frame.y >= 0 && frame.y + frame.height <= view.height)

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
