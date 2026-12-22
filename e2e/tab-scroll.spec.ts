import { devices, expect, test } from '@playwright/test'
import { waitForCodeBlocks } from './fixtures/codeBlocks.ts'

const { viewport, isMobile, hasTouch } = devices['iPhone 13']
test.use({ viewport, isMobile, hasTouch })

test('Workflow opens at its top on a phone, and Plan opens where the reader left it', async ({ page }) => {
  await page.goto('/')
  await waitForCodeBlocks(page)
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY))
  await page.evaluate(() => window.scrollTo(0, 900))
  await expect.poll(scrollY).toBe(900)

  await page.getByRole('tab', { name: 'Workflow' }).tap()
  await expect(page.locator('[data-tab-panel="workflow"]')).toBeVisible()
  await expect.poll(scrollY).toBe(0)

  await page.getByRole('tab', { name: 'Plan' }).tap()
  await expect.poll(scrollY).toBe(900)
})
