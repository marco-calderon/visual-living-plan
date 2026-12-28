import assert from 'node:assert/strict'
import type { Page } from 'playwright'
import { chevron, rowPart, rowsStill } from './planRowChecks.ts'
import { checkShape, dialogStill, isPhone, swipeDown } from './projectGroupChecks.ts'

/**
 * The question before a plan is deleted, checked the same way on the local dashboard
 * (test/dashboardList.test.ts) and the hosted one (e2e/hosted-dashboard-rows.spec.ts).
 * `rows` is what the page lists, so a deleted plan leaves its next answer.
 */
export async function checkDelete(page: Page, rows: Array<{ id: string }>, id: string) {
  let answer: ((ok: boolean) => void) | null = null
  const sent: string[] = []
  await page.route(`**/plans/${id}`, async (route) => {
    if (route.request().method() !== 'DELETE') return route.fallback()
    sent.push(id)
    const ok = await new Promise<boolean>((resolve) => (answer = resolve))
    if (ok) rows.splice(rows.findIndex((row) => row.id === id), 1)
    return ok ? route.fulfill({ json: { ok: true } }) : route.fulfill({ status: 500, body: 'Broken' })
  })
  const reply = async (ok: boolean) => {
    while (!answer) await page.waitForTimeout(10)
    answer(ok)
    answer = null
  }
  const dialog = page.getByRole('alertdialog', { name: 'Delete this plan?' })
  const button = rowPart(page, id, '.dash-delete')
  const ask = async () => {
    await button.click()
    await dialog.waitFor()
    await dialogStill(page)
  }
  const left = async (way: string) => {
    await dialog.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.classList.contains('dash-delete'), undefined, { timeout: 5000 })
    assert.deepEqual(sent, [], way)
  }

  await chevron(page, id).click()
  await rowsStill(page)
  await ask()
  await checkShape(page)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'the page scrolls sideways')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await left('Cancel')
  await ask()
  await page.keyboard.press('Escape')
  await left('Escape')
  if (isPhone(page)) {
    await ask()
    await swipeDown(page, 30)
    await dialogStill(page)
    await checkShape(page)
    await swipeDown(page, 200)
    await left('a swipe down')
  }

  // While the request runs nothing closes it, and a failure has a place to show.
  await ask()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await dialog.getByRole('button', { name: 'Deleting…' }).waitFor()
  await page.keyboard.press('Escape')
  await page.mouse.click(5, 5)
  if (isPhone(page)) await swipeDown(page, 200)
  await page.waitForTimeout(500)
  await checkShape(page)
  await reply(false)
  await dialog.getByRole('alert').waitFor()
  assert.equal(await dialog.getByRole('alert').innerText(), 'Could not delete the plan. Try again.')

  await dialog.getByRole('button', { name: 'Delete' }).click()
  await reply(true)
  await dialog.waitFor({ state: 'hidden' })
  await chevron(page, id).waitFor({ state: 'detached' })
  assert.deepEqual(sent, [id, id])
}
