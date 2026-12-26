import { writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { useOwnPlanServer } from './fixtures/ownServer.ts'

/** The steps run from top to bottom on a phone held upright, and from left to right everywhere else. */

const upright = { width: 390, height: 664 }
const sideways = { width: 844, height: 390 }
const desktop = { width: 1440, height: 900 }

type Box = { id: string; left: number; right: number; top: number; bottom: number }

function boxes(page: Page): Promise<Box[]> {
  return page.locator('.execution-canvas .react-flow__node').evaluateAll((nodes) =>
    nodes.map((node) => {
      const { left, right, top, bottom } = node.getBoundingClientRect()
      return { id: node.getAttribute('data-id') ?? '', left, right, top, bottom }
    }),
  )
}

const step = async (page: Page, id: string) => (await boxes(page)).find((box) => box.id === id) as Box
const down = (steps: Box[]) => steps.length > 1 && steps.slice(1).every((box, index) => box.top > (steps[index]?.bottom ?? 0))
const right = (steps: Box[]) => steps.length > 1 && steps.slice(1).every((box, index) => box.left > (steps[index]?.right ?? 0))
const whole = (steps: Box[], size: { width: number; height: number }) =>
  steps.every((box) => box.left >= 0 && box.right <= size.width && box.top >= 112 && box.bottom <= size.height)

/** The view after its 200 ms moves are over. */
async function settled(page: Page): Promise<Box[]> {
  let last = ''
  await expect
    .poll(async () => {
      const now = JSON.stringify(await boxes(page))
      const same = now === last && now !== '[]'
      last = now
      return same
    }, { intervals: [300] })
    .toBe(true)
  return boxes(page)
}

async function open(page: Page, size: { width: number; height: number }): Promise<Box[]> {
  await page.setViewportSize(size)
  await page.goto('/')
  await page.getByRole('tab', { name: 'Workflow' }).click()
  await expect(page.locator('.execution-canvas .react-flow__node').first()).toBeVisible()
  return settled(page)
}

test.describe('the example plan', () => {
  useOwnPlanServer(9501)

  test('an upright phone stacks the steps and opens at the running one, at a readable size', async ({ page }) => {
    const steps = await open(page, upright)
    expect(steps).toHaveLength(9)
    expect(down(steps)).toBe(true)
    const bar = await page.locator('.view-bar').boundingBox()
    const barTop = bar?.y ?? 0
    const barBottom = barTop + (bar?.height ?? 0)
    for (const box of steps) {
      expect(box.left, box.id).toBeGreaterThanOrEqual(0)
      expect(box.right, box.id).toBeLessThanOrEqual(upright.width)
      expect(box.top >= barBottom || box.bottom <= barTop, `${box.id} is clear of the bar`).toBe(true)
    }
    const running = steps.find((box) => box.id === 'implement') as Box
    expect(running.top).toBeGreaterThanOrEqual(barBottom)
    expect(running.bottom).toBeLessThanOrEqual(upright.height)
    expect(running.right - running.left).toBeGreaterThan(140)

    await page.getByRole('button', { name: 'Fit View' }).click()
    await expect.poll(async () => whole(await boxes(page), upright)).toBe(true)
    expect(whole(await settled(page), upright)).toBe(true)
  })

  for (const [name, size] of [['a desktop', desktop], ['a phone held sideways', sideways]] as const) {
    test(`${name} keeps the steps from left to right`, async ({ page }) => {
      const steps = await open(page, size)
      expect(right(steps)).toBe(true)
      expect(whole(steps, size)).toBe(true)
    })
  }

  test('turning the phone changes the direction and shows the whole diagram', async ({ page }) => {
    await open(page, upright)
    await page.setViewportSize(sideways)
    await expect.poll(async () => right(await boxes(page)) && whole(await boxes(page), sideways)).toBe(true)
    await page.setViewportSize(upright)
    await expect.poll(async () => down(await boxes(page)) && whole(await boxes(page), upright)).toBe(true)
    expect(whole(await settled(page), upright)).toBe(true)
  })

  test('after a zoom, turning the phone keeps the size and the step in the middle', async ({ page }) => {
    await open(page, upright)
    await page.getByRole('button', { name: 'Zoom In' }).click()
    const before = await settled(page)
    const middle = (size: { height: number }) => 60 + (size.height - 60) / 2
    const held = before
      .slice()
      .sort((a, b) => Math.abs((a.top + a.bottom) / 2 - middle(upright)) - Math.abs((b.top + b.bottom) / 2 - middle(upright)))[0] as Box

    for (const size of [sideways, upright]) {
      await page.setViewportSize(size)
      await expect.poll(async () => (size === sideways ? right : down)(await boxes(page))).toBe(true)
      await settled(page)
      const after = await step(page, held.id)
      expect(after.right - after.left).toBeCloseTo(held.right - held.left, 0)
      expect(Math.abs((after.left + after.right) / 2 - size.width / 2)).toBeLessThan(3)
      expect(Math.abs((after.top + after.bottom) / 2 - middle(size))).toBeLessThan(8)
    }

    // The turn can also happen while the Plan tab hides the diagram.
    await page.getByRole('tab', { name: 'Plan', exact: true }).click()
    await page.setViewportSize(sideways)
    await page.getByRole('tab', { name: 'Workflow' }).click()
    await expect.poll(async () => right(await boxes(page))).toBe(true)
    await settled(page)
    const after = await step(page, held.id)
    expect(after.right - after.left).toBeCloseTo(held.right - held.left, 0)
    expect(Math.abs((after.left + after.right) / 2 - sideways.width / 2)).toBeLessThan(3)
  })

  test('a zoomed stack still shows steps after a visit to the Plan tab', async ({ page }) => {
    await open(page, upright)
    await page.getByRole('button', { name: 'Zoom In' }).click()
    const before = (await settled(page)).find((box) => box.id === 'implement') as Box
    for (let visit = 0; visit < 2; visit += 1) {
      await page.getByRole('tab', { name: 'Plan', exact: true }).click()
      await page.getByRole('tab', { name: 'Workflow' }).click()
      await expect.poll(async () => down(await boxes(page))).toBe(true)
      await settled(page)
      const after = await step(page, 'implement')
      expect(after.left).toBeGreaterThanOrEqual(0)
      expect(after.right).toBeLessThanOrEqual(upright.width)
      expect(after.top).toBeGreaterThanOrEqual(60)
      expect(after.bottom).toBeLessThanOrEqual(upright.height)
      expect(after.right - after.left).toBeCloseTo(before.right - before.left, 0)
    }
  })

  test('a jump from a phase to its step and back works in a stack', async ({ page }) => {
    await page.setViewportSize(upright)
    await page.goto('/')
    await page.locator('[data-workflow-jump="design"]').first().click()
    await expect(page.locator('.react-flow__node.workflow-focus')).toBeVisible()
    await settled(page)
    const target = await step(page, 'design')
    expect(target.top).toBeGreaterThanOrEqual(112)
    expect(target.bottom).toBeLessThanOrEqual(upright.height)
    expect(target.right - target.left).toBeGreaterThan(180)
    await page.locator('.react-flow__node.workflow-focus .rf-step-ref').click()
    await expect(page.getByRole('tab', { name: 'Plan', exact: true })).toHaveAttribute('aria-selected', 'true')
  })
})

test.describe('branches and loops', () => {
  const server = useOwnPlanServer(9502, 'watch', 'e2e/fixtures/branch-and-loop-workflow.plan.md')

  for (const [name, size] of [['down', upright], ['right', desktop]] as const) {
    test(`steps that run ${name} do not overlap`, async ({ page }) => {
      const steps = await open(page, size)
      expect(steps).toHaveLength(8)
      for (const [index, a] of steps.entries()) {
        for (const b of steps.slice(index + 1)) {
          const apart = a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top
          expect(apart, `${a.id} and ${b.id}`).toBe(true)
        }
      }
      const at = (id: string) => steps.find((box) => box.id === id) as Box
      if (name === 'down') {
        expect(at('small').right).toBeLessThan(at('large').left)
        expect(at('choose').bottom).toBeLessThan(at('small').top)
        expect(steps.every((box) => box.left >= 0 && box.right <= size.width)).toBe(true)
        for (const label of ['fix', 'again', 'repeat']) {
          const box = await page.locator('.execution-canvas').getByText(label, { exact: true }).boundingBox()
          expect(box?.x, label).toBeGreaterThanOrEqual(0)
        }
      } else {
        expect(at('small').bottom).toBeLessThan(at('large').top)
        expect(at('choose').right).toBeLessThan(at('small').left)
      }
    })
  }

  test('the stack follows the running step at the chosen size', async ({ page }) => {
    await open(page, upright)
    const push = async (nodes: Array<{ id: string; label: string; status: string }>) => {
      const response = await page.request.post('/api/execution/push', { data: { graph: { nodes } } })
      expect(response.ok()).toBe(true)
    }
    await push([{ id: 'start', label: 'Collect the requirements', status: 'active' }])
    await expect(page.locator('.react-flow__node[data-id="start"] .status-active')).toBeAttached()
    for (let press = 0; press < 4; press += 1) await page.getByRole('button', { name: 'Zoom In' }).click()
    await settled(page)
    const before = await step(page, 'release')
    expect(before.bottom).toBeGreaterThan(upright.height)

    await push([
      { id: 'start', label: 'Collect the requirements', status: 'done' },
      { id: 'release', label: 'Release to everyone', status: 'active' },
    ])
    await expect(page.locator('.react-flow__node[data-id="release"] .status-active')).toBeAttached()
    await expect.poll(async () => (await step(page, 'release')).bottom).toBeLessThanOrEqual(upright.height)
    // The move itself zooms out and in again.
    await settled(page)
    const after = await step(page, 'release')
    expect(after.top).toBeGreaterThanOrEqual(112)
    expect(after.right - after.left).toBeCloseTo(before.right - before.left, 0)
  })

  test('after a turn, a new running step stays in view when the browser changes its height', async ({ page }) => {
    await open(page, upright)
    for (let press = 0; press < 5; press += 1) await page.getByRole('button', { name: 'Zoom In' }).click()
    await settled(page)
    for (const size of [sideways, upright]) {
      await page.setViewportSize(size)
      await settled(page)
    }
    const response = await page.request.post('/api/execution/push', {
      data: { graph: { nodes: [{ id: 'release', label: 'Release to everyone', status: 'active' }] } },
    })
    expect(response.ok()).toBe(true)
    await expect(page.locator('.react-flow__node[data-id="release"] .status-active')).toBeAttached()
    await settled(page)
    await page.setViewportSize({ width: 390, height: 720 })
    await settled(page)
    const running = await step(page, 'release')
    expect(running.top).toBeGreaterThanOrEqual(112)
    expect(running.bottom).toBeLessThanOrEqual(720)
  })

  for (const [name, size] of [['a desktop', desktop], ['an upright phone', upright]] as const) {
    test(`Fit View after a jump holds on ${name} when the run sends an update`, async ({ page }) => {
      const push = async (id: string, status: string, detail: string) => {
        const response = await page.request.post('/api/execution/push', {
          data: { graph: { nodes: [{ id, label: id, status, detail }] } },
        })
        expect(response.ok()).toBe(true)
        await expect(page.locator(`.react-flow__node[data-id="${id}"] .rf-step-detail`)).toHaveText(detail)
      }
      await open(page, size)
      await push('start', 'active', 'First')
      await page.getByRole('button', { name: 'Zoom In' }).click()
      await page.getByRole('tab', { name: 'Plan', exact: true }).click()
      await page.locator('[data-workflow-jump]').first().click()
      await expect(page.locator('.react-flow__node.workflow-focus')).toBeVisible()
      await settled(page)
      await push('release', 'active', 'Second')
      await page.getByRole('button', { name: 'Fit View' }).click()
      expect(whole(await settled(page), size)).toBe(true)

      await push('release', 'active', 'Third')
      expect(whole(await settled(page), size)).toBe(true)
      await page.locator('.react-flow__pane').click({ position: { x: size.width / 2, y: 80 } })
      expect(whole(await settled(page), size)).toBe(true)
    })
  }

  test('a plan that shrinks to one step shows it in the middle', async ({ page }) => {
    await open(page, upright)
    await writeFile(
      server.planPath(),
      '---\ntitle: One step\nsummary: One step is left.\nmode: watch\n---\n# One step\n\n<workflow id="flow" title="Expected execution">\n```workflow\nonly | The only step | work\n```\n</workflow>\n\n<phase id="work" title="Work" status="pending">\nDo it.\n</phase>\n',
    )
    await expect.poll(async () => (await boxes(page)).length).toBe(1)
    await settled(page)
    const only = await step(page, 'only')
    expect(Math.abs((only.left + only.right) / 2 - upright.width / 2)).toBeLessThan(3)
  })
})
