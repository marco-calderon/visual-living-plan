import { expect, test, type Locator, type Page } from '@playwright/test'
import { startHostedServer, type HostedServer } from './fixtures/hostedServer'
import { useOwnPlanServer } from './fixtures/ownServer'
import { progressPayload } from './fixtures/progressPlans'
import { showAllPlans } from '../test/showAllPlans.ts'

/**
 * A menu or a popover fades out for 200 ms after it closes. It must stay where it was open until
 * it is gone. Each test records the place and the size of one in every frame of its exit.
 */

type Box = { left: number; top: number; width: number; height: number }
type RecordingWindow = Window & { __exit?: { frames: Box[]; done: boolean } }

/** Closes the popup with `close`, and checks that it did not move or change size on its way out. */
async function staysInPlace(popup: Locator, close: () => Promise<void>): Promise<void> {
  const page = popup.page()
  await expect(popup).toBeVisible()
  await popup.evaluate(async (element) => {
    await Promise.all(element.getAnimations().map((animation) => animation.finished.catch(() => undefined)))
    // A slow computer draws only a few frames in 200 ms.
    ;(element as HTMLElement).style.transitionDuration = '800ms'
    // The positioner has no transition, so its box is the place of the popup without the scale.
    const positioner = element.parentElement as HTMLElement
    const recording = { frames: [] as Box[], done: false }
    ;(window as RecordingWindow).__exit = recording
    const watch = () => {
      const style = getComputedStyle(element)
      if (!element.isConnected || style.display === 'none' || style.visibility === 'hidden' || positioner.hidden) {
        recording.done = true
        return
      }
      const { left, top } = positioner.getBoundingClientRect()
      const { offsetWidth: width, offsetHeight: height } = element as HTMLElement
      recording.frames.push({ left, top, width, height })
      requestAnimationFrame(watch)
    }
    watch()
  })
  await close()
  await page.waitForFunction(() => (window as RecordingWindow).__exit?.done)
  const frames = await page.evaluate(() => (window as RecordingWindow).__exit?.frames ?? [])
  const [first] = frames
  expect(frames.length).toBeGreaterThan(3)
  const moved = frames.filter((frame) =>
    (Object.keys(first) as Array<keyof Box>).some((side) => Math.abs(frame[side] - first[side]) > 1),
  )
  expect.soft({ first, moved: moved.slice(0, 2) }).toEqual({ first, moved: [] })
}

const escape = (page: Page) => () => page.keyboard.press('Escape')

test.describe('the dashboard', () => {
  let server: HostedServer

  test.beforeAll(async () => {
    test.setTimeout(240_000)
    server = await startHostedServer('dropdown-close', 9503, {})
  })
  test.afterAll(async () => {
    await server?.stop()
  })
  test.use({ serviceWorkers: 'block' })

  for (const size of [
    { name: 'phone', width: 390, height: 844 },
    { name: 'desktop', width: 1280, height: 900 },
  ]) {
    test(`the menus stay in place while they close on a ${size.name}`, async ({ page }) => {
      await page.setViewportSize(size)
      const response = await page.context().request.post(`${server.url}/api/auth/sign-up/email`, {
        headers: { origin: server.url },
        data: { name: 'Olive Owner', email: `olive-${Date.now()}@example.com`, password: 'invented-password-1' },
      })
      expect(response.ok(), await response.text()).toBe(true)
      const payload = progressPayload()
      await page.route(/\/api\/account\/changes/, (route) =>
        route.fulfill({ json: { account: 'olive', seq: 1, full: true, agents: [], removed: [], created: [], ...payload } }),
      )
      await showAllPlans(page)
      await page.goto(`${server.url}/dashboard`)
      await expect(page.getByRole('link', { name: 'Trail map offline mode' })).toBeVisible()

      const menu = page.locator('.plan-menu-popup')
      const filter = page.getByRole('button', { name: /^Filter: / })
      await test.step('filter, Escape', async () => {
        await filter.click()
        await staysInPlace(menu, escape(page))
      })
      await test.step('filter, a press on its button', async () => {
        await filter.click()
        await staysInPlace(menu, () => filter.click())
      })
      await test.step('filter, a period', async () => {
        await filter.click()
        await staysInPlace(menu, () => page.getByRole('menuitemradio', { name: /^This month/ }).click())
      })
      await test.step('project section', async () => {
        await page.locator('.dash-group-menu').first().click()
        await staysInPlace(menu, escape(page))
      })
      // On a phone the colors and icons are in a drawer, which slides out.
      if (size.name === 'desktop')
        await test.step('color and icon of a project', async () => {
          await page.getByRole('button', { name: /^Color and icon of / }).first().click()
          await staysInPlace(page.locator('.look-popover'), escape(page))
        })
      await test.step('account', async () => {
        await page.getByRole('button', { name: 'Account menu' }).click()
        await staysInPlace(menu, escape(page))
      })
    })
  }
})

test.describe('a plan page', () => {
  useOwnPlanServer(9504, 'watch', 'examples/component-showcase.plan.md')

  const popover = (page: Page, name: string) => page.locator(`.plan-popover.${name}`)

  test('the lists and the toolbar popovers stay in place while they close', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('body')).toHaveAttribute('data-plan-connection', 'open')
    const list = page.locator('.plan-select-popup[data-open]')
    const triggers = page.locator('[data-plan-rendered] .plan-select-trigger')
    await expect(triggers).toHaveCount(2)
    for (const trigger of await triggers.all()) {
      await trigger.click()
      await staysInPlace(list, escape(page))
      await trigger.click()
      await staysInPlace(list, () => list.getByRole('option').last().click())
    }
    await page.locator('[data-plan-details-toggle]').click()
    await staysInPlace(page.locator('.plan-card[data-open]'), escape(page))
    const plans = page.locator('[data-processes-toggle]')
    await plans.click()
    await staysInPlace(popover(page, 'processes-panel'), escape(page))
  })

  test('the comment popover stays in place while it closes', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('body')).toHaveAttribute('data-plan-connection', 'open')
    await page.getByRole('tab', { name: 'Plan' }).click()
    const part = page.locator('[data-plan-part]').filter({ hasText: 'Redis dependency' }).last()
    const partId = await part.getAttribute('data-plan-part')
    const kind = await part.getAttribute('data-plan-kind')
    const posted = await page.request.post('/api/comments', { data: { partId, kind, excerpt: 'Redis dependency', text: 'Mention the timeout.' } })
    expect(posted.ok()).toBe(true)
    await part.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await expect(page.locator('.plan-grab-mark').first()).toBeInViewport()
    await page.locator('.plan-grab-mark').first().click()
    const comments = popover(page, 'plan-comment-popover')
    await expect(comments).toContainText('Mention the timeout.')
    await staysInPlace(comments, escape(page))
  })

  test('the editor popovers stay in place while they close', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('body')).toHaveAttribute('data-plan-editable', 'true')
    const edit = async (block: Locator) => {
      await block.hover()
      await page.locator('[data-plan-block-edit]').click()
    }
    await test.step('icon', async () => {
      await edit(page.locator('[data-plan-rendered] [data-entry="callout"]').first())
      await page.locator('[data-icon-picker]').first().click()
      await staysInPlace(popover(page, 'plan-icon-popover'), escape(page))
      await page.keyboard.press('Escape')
    })
    await test.step('table column', async () => {
      await edit(page.locator('[data-plan-rendered] [data-plan-data-table]').first())
      await page.locator('[data-dt-column-menu]').first().click()
      await staysInPlace(popover(page, 'plan-dt-column-popover'), escape(page))
      await page.keyboard.press('Escape')
    })
    await test.step('status', async () => {
      await edit(page.locator('[data-plan-rendered] [data-entry="checklist"]').first())
      await page.locator('[data-status-picker]').first().click()
      await staysInPlace(popover(page, 'plan-status-popover'), () => page.locator('[data-status-option="blocked"]').click())
    })
  })
})
