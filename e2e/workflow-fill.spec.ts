import type { ChildProcess } from 'node:child_process'
import { devices, expect, test, type Locator } from '@playwright/test'
import { startPlanServer, stopPlanServer } from './fixtures/ownServer.ts'

const phone = devices['iPhone 13'].viewport
const sizes = [
  { name: 'desktop', viewport: { width: 1440, height: 900 } },
  { name: 'wide desktop', viewport: { width: 1920, height: 1080 } },
  { name: 'phone', viewport: phone },
  { name: 'phone on its side', viewport: { width: phone.height, height: phone.width } },
]

/** Whether a press in the middle of the element reaches it, not something drawn over it. */
function onTop(target: Locator): Promise<boolean> {
  return target.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    // A zoom button at its limit is disabled and lets the press through to its own group.
    const owner = node.matches(':disabled') ? node.parentElement : node
    return hit !== null && owner !== null && owner.contains(hit)
  })
}

/** The diagram's edges, and the space it has: the window under the title bar. */
function edges(canvas: Locator) {
  return canvas.evaluate((node) => {
    const { left, top, right, bottom } = node.getBoundingClientRect()
    const bar = document.querySelector('.titlebar')?.getBoundingClientRect().bottom
    return {
      canvas: { left, top, right, bottom },
      space: { left: 0, top: bar, right: document.documentElement.clientWidth, bottom: window.innerHeight },
    }
  })
}

// A review of this file's own. Other specs decide the shared one, which takes its buttons off the page.
const REVIEW_PORT = 9498
const REVIEW_URL = `http://127.0.0.1:${REVIEW_PORT}/`
let reviewServer: ChildProcess | undefined
test.beforeAll(async () => {
  reviewServer = await startPlanServer(REVIEW_PORT, 'review')
})
test.afterAll(() => stopPlanServer(reviewServer))

for (const mode of [{ name: 'watch', url: 'http://127.0.0.1:9478/' }, { name: 'review', url: REVIEW_URL }]) {
  for (const { name, viewport } of sizes) {
    test(`the workflow diagram fills the ${name} window under the title bar, in ${mode.name}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await page.goto(mode.url)
      await page.getByRole('tab', { name: 'Workflow' }).click()
      const canvas = page.locator('.execution-canvas')
      const steps = canvas.locator('.react-flow__node')
      await expect(steps.first()).toBeVisible()

      const { canvas: box, space } = await edges(canvas)
      expect(box).toEqual(space)
      expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0)

      // The first view keeps every step clear of the floating bar. On a phone held upright a long
      // workflow opens at its running step, so earlier steps are above the bar and later ones below the window.
      await expect
        .poll(async () => {
          const bar = await page.locator('.view-bar').boundingBox()
          const boxes = await steps.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON() as DOMRect))
          const barTop = bar?.y ?? 0
          const barBottom = barTop + (bar?.height ?? 0)
          return boxes.every(
            (step) =>
              step.left >= 0 &&
              step.right <= viewport.width &&
              (name === 'phone'
                ? step.top >= barBottom || step.bottom <= barTop
                : step.top >= barBottom && step.bottom <= viewport.height),
          )
        })
        .toBe(true)

      for (const control of ['Zoom In', 'Zoom Out', 'Fit View']) {
        expect(await onTop(canvas.getByRole('button', { name: control })), control).toBe(true)
      }
      expect(await onTop(canvas.locator('.react-flow__minimap')), 'small map').toBe(true)
      expect(await onTop(page.getByRole('tab', { name: 'Plan', exact: true })), 'Plan tab').toBe(true)
      const contents = page.locator('[data-toc-toggle]')
      expect(await onTop(contents), 'Contents button').toBe(true)
    })
  }
}

test('the diagram follows the window, and the contents dock again on the Plan tab', async ({ page }) => {
  await page.goto('/')
  const contents = page.locator('#plan-toc')
  await expect(contents).not.toHaveAttribute('inert')
  await page.getByRole('tab', { name: 'Workflow' }).click()
  const canvas = page.locator('.execution-canvas')
  // The canvas code replaces its placeholder before the steps show.
  await expect(canvas.locator('.react-flow__node').first()).toBeVisible()
  await expect(contents).toHaveAttribute('inert')

  await page.setViewportSize({ width: 1300, height: 600 })
  const { canvas: box, space } = await edges(canvas)
  expect(box).toEqual(space)

  await page.locator('[data-toc-toggle]').click()
  await expect(contents).toBeInViewport()
  await contents.locator('a[data-toc="section"]').first().click()
  await expect(page.getByRole('tab', { name: 'Plan', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(contents).not.toHaveAttribute('inert')
  await expect(contents).toBeInViewport()
})

test.describe('a tall workflow', () => {
  let server: ChildProcess
  test.beforeAll(async () => {
    server = await startPlanServer(9497, 'watch', 'e2e/fixtures/tall-workflow.plan.md')
  })
  test.afterAll(() => stopPlanServer(server))

  for (const viewport of [{ width: 844, height: 390 }, { width: 750, height: 342 }, { width: 390, height: 664 }]) {
    test(`stays clear of the floating bar at ${viewport.width}x${viewport.height}, on opening and on Fit View`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await page.goto('http://127.0.0.1:9497/')
      await page.getByRole('tab', { name: 'Workflow' }).click()
      const steps = page.locator('.execution-canvas .react-flow__node')
      await expect(steps).toHaveCount(14)
      const clear = async () => {
        const bar = await page.locator('.view-bar').boundingBox()
        const boxes = await steps.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON() as DOMRect))
        return boxes.every((step) => step.top >= (bar?.y ?? 0) + (bar?.height ?? 0) && step.bottom <= viewport.height)
      }
      await expect.poll(clear).toBe(true)

      const zoomIn = page.getByRole('button', { name: 'Zoom In' })
      for (let press = 0; press < 7; press += 1) await zoomIn.click()
      await expect.poll(clear).toBe(false)
      await page.getByRole('button', { name: 'Fit View' }).click()
      await expect.poll(clear).toBe(true)
    })
  }
})

test('Fit View after a jump to a step shows the whole diagram, each time', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-workflow-jump="implement"]').first().click()
  const steps = page.locator('.execution-canvas .react-flow__node')
  await expect(page.locator('.react-flow__node.workflow-focus')).toBeVisible()
  const allInView = async () => {
    const boxes = await steps.evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().toJSON() as DOMRect))
    return boxes.length > 1 && boxes.every((step) => step.left >= 0 && step.right <= 1440)
  }
  await expect.poll(allInView).toBe(false)
  for (let press = 0; press < 3; press += 1) {
    await page.getByRole('button', { name: 'Fit View' }).click()
    // Longer than the 200 ms move, so a view that goes back to the step shows.
    await page.waitForTimeout(500)
    expect(await allInView(), `press ${press + 1}`).toBe(true)
  }
})

test('the Messages button leaves the zoom buttons free on a small phone held sideways', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 })
  await page.goto(REVIEW_URL)
  // The space of the tray beside its button reaches over the zoom buttons without a review bar.
  await page.evaluate(() => document.body.classList.remove('has-review-bar'))
  await page.getByRole('tab', { name: 'Workflow' }).click()
  await expect(page.locator('.execution-canvas .react-flow__node').first()).toBeVisible()
  const messages = page.locator('.plan-agent-toggle')
  await expect(messages).toBeVisible()
  expect(await onTop(messages)).toBe(true)
  for (const control of ['Zoom In', 'Zoom Out', 'Fit View']) {
    expect(await onTop(page.getByRole('button', { name: control })), control).toBe(true)
  }
  await messages.click()
  await expect(page.getByRole('region', { name: 'Messages sent to the agent' })).toBeVisible()
})
