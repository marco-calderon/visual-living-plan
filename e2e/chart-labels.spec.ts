import { expect, test } from '@playwright/test'
import { useOwnPlanServer } from './fixtures/ownServer.ts'

useOwnPlanServer(9496, 'watch', 'e2e/fixtures/chart-labels.plan.md')

test('a chart without ariaLabel is drawn and named, and the page has no error', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => {
    errors.push(error.message)
  })
  await page.goto('/')

  const charts = page.locator('[data-plan-rendered] .vlp-chart svg[role="img"]')
  await expect.poll(async () => (errors.length > 0 ? errors : await charts.count())).toBe(4)
  const names = await charts.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))
  expect(names).toEqual(['Bar chart', 'Rejects by window', 'Line chart', 'p99 latency by day'])

  await expect(page.getByText('Last paragraph.')).toBeVisible()
  expect(errors).toEqual([])
})
