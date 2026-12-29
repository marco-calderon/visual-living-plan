import { devices, expect, test, type Page } from '@playwright/test'
import { loadClientAssets } from '../src/assets.ts'
import { renderDashboardPage } from '../src/dashboardPage.ts'
import { waitForCodeBlocks } from './fixtures/codeBlocks.ts'
import { swipe } from './fixtures/swipe.ts'

const REVIEW = 'http://127.0.0.1:9479/'
const TOP = ['.titlebar', '.view-bar']
const BOTTOM = ['.plan-toc-toggle', '.plan-corner-actions', '.review-dock .plan-btn']

const onScreen = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((node) => {
      const { top, bottom } = node.getBoundingClientRect()
      return bottom > 0 && top < window.innerHeight
    })

async function expectBars(page: Page, shown: { top: boolean; bottom: boolean }): Promise<void> {
  for (const selector of TOP) await expect.poll(() => onScreen(page, selector), selector).toBe(shown.top)
  for (const selector of BOTTOM) await expect.poll(() => onScreen(page, selector), selector).toBe(shown.bottom)
}

async function open(page: Page): Promise<void> {
  await page.goto(REVIEW)
  await waitForCodeBlocks(page)
  await expect(page.locator('.plan-corner-actions')).toBeVisible()
}

test.describe('phone', () => {
  const { viewport, userAgent, isMobile, hasTouch } = devices['iPhone 13']
  test.use({ viewport, userAgent, isMobile, hasTouch })

  test('every bar leaves on the way down and comes back on the way up', async ({ page }) => {
    await open(page)
    await expectBars(page, { top: true, bottom: true })
    await swipe(page, 450)
    await expectBars(page, { top: false, bottom: false })
    await swipe(page, -60)
    await expectBars(page, { top: true, bottom: true })
  })

  test('the buttons at the bottom come back at the end of the page', async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight - window.innerHeight - 300))
    await expectBars(page, { top: true, bottom: true })
    await swipe(page, 200)
    await expectBars(page, { top: false, bottom: false })
    await swipe(page, 300)
    await expectBars(page, { top: false, bottom: true })
    // Using one of them brings back the rest, so the contents open under the title bar.
    await page.locator('.plan-toc-toggle').tap()
    await expect(page.locator('#plan-toc')).toHaveAttribute('data-open', 'true')
    await expectBars(page, { top: true, bottom: true })
  })

  test('a jump that no finger made leaves the bars', async ({ page }) => {
    await open(page)
    await page.evaluate(() => window.scrollTo(0, 900))
    await page.waitForTimeout(300)
    await expectBars(page, { top: true, bottom: true })
  })

  test('the open contents keep the bars', async ({ page }) => {
    await open(page)
    await page.locator('.plan-toc-toggle').tap()
    await expect(page.locator('#plan-toc')).toHaveAttribute('data-open', 'true')
    // Beside the drawer, where the page scrolls.
    await swipe(page, 400, 370)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200)
    await expectBars(page, { top: true, bottom: true })
  })

  test('the dashboard bar leaves and comes back', async ({ page }) => {
    const assets = await loadClientAssets()
    await page.route('**/dashboard', (route) => route.fulfill({ contentType: 'text/html', body: renderDashboardPage(assets!) }))
    await page.goto('/dashboard')
    await expect(page.locator('.titlebar')).toBeVisible()
    // Room to scroll, whatever the list holds.
    await page.addStyleTag({ content: 'body { min-height: 3000px }' })
    await swipe(page, 400)
    await expect.poll(() => onScreen(page, '.titlebar')).toBe(false)
    await swipe(page, -60)
    await expect.poll(() => onScreen(page, '.titlebar')).toBe(true)
  })
})

test('on a computer the bars stay', async ({ page }) => {
  await open(page)
  await page.mouse.move(700, 450)
  await page.mouse.wheel(0, 700)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500)
  for (const selector of [...TOP, '.plan-corner-actions']) expect(await onScreen(page, selector), selector).toBe(true)
})
