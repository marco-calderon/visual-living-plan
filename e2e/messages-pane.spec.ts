import { devices, expect, test, type Page } from '@playwright/test'
import { useOwnPlanServer } from './fixtures/ownServer.ts'

// The Messages pane makes room beside the plan. It never covers it.

useOwnPlanServer(9518, 'review')

const pane = (page: Page) => page.getByRole('region', { name: 'Messages sent to the agent' })
const toggle = (page: Page) => page.locator('.plan-agent-toggle')
const width = (page: Page) => pane(page).evaluate((node) => Math.round(node.getBoundingClientRect().width))

async function load(page: Page) {
  await page.goto('/')
  await expect(page.locator('body')).toHaveAttribute('data-plan-connection', 'open')
}

async function openPane(page: Page) {
  await toggle(page).click()
  await expect(pane(page)).toBeVisible()
  await settled(page)
}

/** The transition ends with the pane at its published size. */
async function settled(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const root = document.documentElement
        return ['--pane-left', '--pane-right', '--pane-bottom'].every((name) => {
          const target = root.style.getPropertyValue(name) || '0px'
          return !target.endsWith('px') || Math.abs(parseFloat(target) - parseFloat(getComputedStyle(root).getPropertyValue(name))) < 0.5
        }) && root.getAnimations().length === 0
      }),
    )
    .toBe(true)
}

/** Every part of the page that overlaps the pane. */
function covered(page: Page) {
  return page.evaluate(() => {
    const at = document.querySelector('.plan-agent-pane')!.getBoundingClientRect()
    const parts = ['.plan-document', '.view-bar', '.plan-toc', '.plan-toc-toggle', '.plan-corner-actions', '.review-bar', '.execution-canvas']
    return parts.filter((selector) => {
      const node = document.querySelector(selector)
      const box = node?.getBoundingClientRect()
      if (!node || !box?.width || !box.height || getComputedStyle(node).display === 'none') return false
      // A closed contents drawer waits off to the side.
      if (selector === '.plan-toc' && getComputedStyle(node).transform !== 'none') return false
      return box.left < at.right - 1 && box.right > at.left + 1 && box.top < at.bottom && box.bottom > at.top
    })
  })
}

for (const viewport of [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 1280, height: 800 },
  { width: 820, height: 1180 },
]) {
  test(`the plan makes room on both sides at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await load(page)
    await openPane(page)
    for (const side of ['right', 'left']) {
      await expect(pane(page)).toHaveAttribute('data-side', side)
      await settled(page)
      expect(await covered(page)).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
      await page.getByRole('tab', { name: 'Workflow' }).click()
      await expect(page.locator('.execution-canvas .react-flow__node').first()).toBeVisible()
      expect(await covered(page)).toEqual([])
      await page.getByRole('tab', { name: 'Plan', exact: true }).click()
      if (side === 'right') await page.getByRole('button', { name: 'Move messages to the left' }).click()
    }
  })
}

test('the contents stay beside the plan while both fit, and become a drawer when they do not', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await load(page)
  await openPane(page)
  await expect(page.locator('.plan-toc-toggle')).toBeHidden()
  const gap = await page.evaluate(
    () => document.querySelector('.plan-document')!.getBoundingClientRect().left - document.querySelector('.plan-toc')!.getBoundingClientRect().right,
  )
  expect(gap).toBeGreaterThanOrEqual(19)
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.locator('.plan-toc-toggle')).toBeVisible()
  await page.locator('.plan-toc-toggle').click()
  await expect(page.locator('#plan-toc')).toHaveAttribute('data-open', 'true')
})

test('the reading place holds while the plan wraps to its new width', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1000 })
  await load(page)
  const heading = page.locator('#plan-fail-mode')
  // The heading is the first block below the bar, so nothing above it in view can wrap and push it.
  // Tried until it holds: the page can still be at its own scroll from loading.
  await expect
    .poll(() =>
      heading.evaluate((node) => {
        const edge = document.querySelector('.view-bar')!.getBoundingClientRect().bottom
        const off = node.getBoundingClientRect().top - edge - 8
        window.scrollBy({ top: off, behavior: 'instant' })
        return Math.abs(off)
      }),
    )
    .toBeLessThan(1)
  const top = () => heading.evaluate((node) => node.getBoundingClientRect().top)
  const before = await top()
  const scrolled = await page.evaluate(() => window.scrollY)
  await openPane(page)
  await page.waitForTimeout(400)
  expect(Math.abs((await top()) - before)).toBeLessThan(3)
  // The plan above did wrap, so the page had to scroll to keep the place.
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrolled)).toBeGreaterThan(20)
  await page.getByRole('button', { name: 'Move messages to the left' }).click()
  await expect(pane(page)).toHaveAttribute('data-side', 'left')
  await page.waitForTimeout(700)
  expect(Math.abs((await top()) - before)).toBeLessThan(3)
  await page.getByRole('button', { name: 'Close messages' }).click()
  await page.waitForTimeout(400)
  expect(Math.abs((await top()) - before)).toBeLessThan(3)
  await expect(toggle(page)).toBeFocused()
})

/** Puts a section 130px from the top at a width where the pane makes the plan wrap. Returns its place, read again on each call. */
async function readAt(page: Page) {
  await page.setViewportSize({ width: 820, height: 900 })
  await load(page)
  const heading = page.locator('#plan-fail-mode')
  await expect
    .poll(() =>
      heading.evaluate((node) => {
        const off = node.getBoundingClientRect().top - 130
        window.scrollBy({ top: off, behavior: 'instant' })
        return Math.abs(off)
      }),
    )
    .toBeLessThan(1)
  return () => heading.evaluate((node) => node.getBoundingClientRect().top)
}

test('the reading place holds when the pane opens on the Workflow tab', async ({ page }) => {
  const top = await readAt(page)
  const before = await top()
  await page.getByRole('tab', { name: 'Workflow' }).click()
  await openPane(page)
  await page.getByRole('tab', { name: 'Plan', exact: true }).click()
  expect(Math.abs((await top()) - before)).toBeLessThan(3)

  // Also when the plan comes back while the pane still moves.
  await page.getByRole('tab', { name: 'Workflow' }).click()
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[aria-label="Close messages"]')!.click()
    setTimeout(() => document.querySelector<HTMLElement>('[data-tab-target="plan"]')!.click(), 60)
  })
  await expect(page.getByRole('tab', { name: 'Plan', exact: true })).toHaveAttribute('aria-selected', 'true')
  await page.waitForTimeout(700)
  expect(Math.abs((await top()) - before)).toBeLessThan(3)
})

for (const target of ['workflow', 'section'] as const) {
  test(`Back returns to the reading place after a jump to a ${target} and a pane change`, async ({ page }) => {
    const top = await readAt(page)
    const before = await top()
    const jump = () => page.evaluate((kind) => [...document.querySelectorAll<HTMLElement>(`#plan-toc a[data-toc="${kind}"]`)].at(-1)!.click(), target)
    await jump()
    await page.waitForTimeout(800)
    await openPane(page)
    await page.goBack()
    await page.waitForTimeout(200)
    expect(Math.abs((await top()) - before)).toBeLessThan(3)
    await jump()
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: 'Close messages' }).click()
    await page.waitForTimeout(400)
    await page.goBack()
    await page.waitForTimeout(200)
    expect(Math.abs((await top()) - before)).toBeLessThan(3)
  })
}

test('Back while the pane has just stopped moving stays at the reading place', async ({ page }) => {
  const top = await readAt(page)
  const before = await top()
  await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('#plan-toc a[data-toc="section"]')].at(-1)!.click())
  await page.waitForTimeout(800)
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('.plan-agent-toggle')!.click()
    setTimeout(() => history.back(), 255)
  })
  await page.waitForTimeout(900)
  expect(Math.abs((await top()) - before)).toBeLessThan(3)
})

test('a jump right after the pane opens arrives', async ({ page }) => {
  await readAt(page)
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('.plan-agent-toggle')!.click()
    setTimeout(() => [...document.querySelectorAll<HTMLElement>('#plan-toc a[data-toc="section"]')].at(-1)!.click(), 100)
  })
  await expect(page.locator('.plan-ref-focus')).toBeInViewport({ timeout: 3000 })
  await page.waitForTimeout(500)
  await expect(page.locator('.plan-ref-focus')).toBeInViewport()
})

test('Apply changes stays clear of the corner buttons', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await load(page)
  await expect(page.locator('body')).toHaveAttribute('data-plan-editable', 'true')
  // The first paragraph under the title. A click in a block's text opens its editor.
  await page.locator('[data-plan-rendered] > p[data-plan-block]').first().click()
  await expect(page.locator('[data-plan-block-editor] [contenteditable="true"]')).toBeFocused()
  await page.keyboard.type('changed ')
  const apply = page.locator('.plan-apply-bar').getByRole('button', { name: /Apply/ })
  await expect(apply).toBeVisible()
  await openPane(page)
  for (const width of [1224, 1368, 1440, 1536, 1920]) {
    await page.setViewportSize({ width, height: 900 })
    await settled(page)
    const hits = await apply.evaluate((node) => {
      const box = node.getBoundingClientRect()
      return [0.05, 0.5, 0.95].every((part) => node.contains(document.elementFromPoint(box.left + box.width * part, box.top + box.height / 2)))
    })
    expect(hits, `at ${width}px`).toBe(true)
  }
})

test('a pane closed in a narrow window stays closed', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 })
  await load(page)
  await openPane(page)
  await page.setViewportSize({ width: 600, height: 800 })
  await page.getByRole('button', { name: 'Close messages' }).click()
  await page.setViewportSize({ width: 900, height: 800 })
  await load(page)
  await expect(pane(page)).toBeHidden()
})

test('the edge resizes the pane, and the browser remembers side, width, and open', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await load(page)
  await expect(pane(page)).toBeHidden()
  await openPane(page)
  await expect(page.getByLabel('Add a message')).toBeFocused()
  expect(await width(page)).toBe(360)

  const edge = page.getByRole('separator', { name: 'Width of the messages pane' })
  const box = (await edge.boundingBox())!
  await page.mouse.move(box.x + 2, 400)
  await page.mouse.down()
  await page.mouse.move(box.x - 78, 400, { steps: 6 })
  await page.mouse.up()
  expect(await width(page)).toBe(440)
  await edge.press('ArrowRight')
  await settled(page)
  expect(await width(page)).toBe(420)
  await edge.press('ArrowLeft')
  await page.getByRole('button', { name: 'Move messages to the left' }).click()
  await expect(pane(page)).toHaveAttribute('data-side', 'left')

  await page.reload()
  await expect(pane(page)).toBeVisible()
  await expect(pane(page)).toHaveAttribute('data-side', 'left')
  await expect.poll(() => width(page)).toBe(440)

  await edge.dblclick()
  await expect.poll(() => width(page)).toBe(360)
  await page.getByRole('button', { name: 'Close messages' }).click()
  await page.reload()
  await expect(toggle(page)).toBeVisible()
  await expect(pane(page)).toBeHidden()
})

test('the pane stays open while the person works in the plan', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await load(page)
  await toggle(page).hover()
  await page.waitForTimeout(300)
  await expect(pane(page)).toBeHidden()
  await openPane(page)
  await page.getByLabel('Add a message').fill('Half a thought')
  await page.getByText('Fail closed').click()
  await expect(pane(page)).toBeVisible()
  await page.getByRole('button', { name: 'Close messages' }).click()
  await openPane(page)
  await expect(page.getByLabel('Add a message')).toHaveValue('Half a thought')
})

test('a reply while the pane is closed marks the button and leaves the plan still', async ({ page }) => {
  await load(page)
  const posted = await page.request.post('/api/comments', { data: { partId: 'review:message', kind: 'message', text: 'A question' } })
  const { comment } = (await posted.json()) as { comment: { id: string } }
  await expect(toggle(page)).toHaveAccessibleName(/, 1 in total/)
  const left = () => page.locator('.plan-document').evaluate((node) => node.getBoundingClientRect().left)
  const before = await left()
  await page.request.post(`/api/comments/${comment.id}/reply`, { data: { text: 'The answer' } })
  await expect(page.locator('.plan-agent-new')).toBeVisible()
  await expect(toggle(page)).toHaveText('New reply')
  await expect(pane(page)).toBeHidden()
  expect(await left()).toBe(before)
  await openPane(page)
  await expect(page.getByText('The answer')).toBeInViewport()
  await page.getByRole('button', { name: 'Close messages' }).click()
  await expect(page.locator('.plan-agent-new')).toHaveCount(0)
})

test('the closed button is round, and leaves the small map and the corner buttons free', async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 844, height: 390 }]) {
    await page.setViewportSize(viewport)
    await load(page)
    const box = (await toggle(page).boundingBox())!
    expect([Math.round(box.width), Math.round(box.height)]).toEqual([48, 48])
    await page.getByRole('tab', { name: 'Workflow' }).click()
    await expect(page.locator('.execution-canvas .react-flow__minimap')).toBeVisible()
    for (const selector of ['.react-flow__minimap', '.react-flow__controls', '.plan-corner-actions', '.review-bar']) {
      const other = (await page.locator(selector).first().boundingBox())!
      const apart = other.x >= box.x + box.width || other.x + other.width <= box.x || other.y >= box.y + box.height || other.y + other.height <= box.y
      expect(apart, `${selector} at ${viewport.width}px`).toBe(true)
    }
  }
})

/** A message with an answer, so that the closed button says New reply. */
async function newReply(page: Page, text: string) {
  const posted = await page.request.post('/api/comments', { data: { partId: 'review:message', kind: 'message', text } })
  const { comment } = (await posted.json()) as { comment: { id: string } }
  // A reply that is there when the page first reads the messages is not new.
  await expect(page.locator('.plan-agent-pane').getByText(text, { exact: true })).toBeAttached()
  await page.request.post(`/api/comments/${comment.id}/reply`, { data: { text: `Answer to ${text}` } })
  await expect(toggle(page)).toHaveText('New reply')
}

test('New reply keeps white words on blue under the pointer', async ({ page }) => {
  await load(page)
  await newReply(page, 'Hover question')
  await toggle(page).hover()
  await expect(toggle(page)).toHaveCSS('background-color', 'rgb(9, 94, 168)')
  await expect(toggle(page)).toHaveCSS('color', 'rgb(255, 255, 255)')
})

test('New reply leaves the small map free on a phone held sideways', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await load(page)
  await newReply(page, 'Map question')
  await page.getByRole('tab', { name: 'Workflow' }).click()
  const map = page.locator('.execution-canvas .react-flow__minimap')
  await expect(map).toBeVisible()
  const right = await map.evaluate((node) => node.getBoundingClientRect().right)
  expect(right).toBeLessThanOrEqual((await toggle(page).boundingBox())!.x)
})

for (const width of [390, 768, 820]) {
  test(`Apply changes stays clear of the Messages button at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await load(page)
    await expect(page.locator('body')).toHaveAttribute('data-plan-editable', 'true')
    await page.locator('[data-plan-rendered] > p[data-plan-block]').first().click()
    await expect(page.locator('[data-plan-block-editor] [contenteditable="true"]')).toBeFocused()
    await page.keyboard.type('changed ')
    await page.keyboard.press('Control+Enter')
    const apply = page.locator('.plan-apply-bar').getByRole('button', { name: /Apply/ })
    await expect(apply).toBeVisible()
    const free = async () => {
      const button = (await toggle(page).boundingBox())!
      const bar = (await page.locator('.plan-apply-bar').boundingBox())!
      return bar.y + bar.height <= button.y
    }
    await expect.poll(free).toBe(true)
    await newReply(page, `Apply question ${width}`)
    await expect.poll(free).toBe(true)
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect.poll(free).toBe(true)
    await apply.click({ trial: true })
  })
}

test.describe('phone', () => {
  const { viewport, userAgent, isMobile, hasTouch } = devices['iPhone 13']
  test.use({ viewport, userAgent, isMobile, hasTouch })

  const height = (page: Page) => pane(page).evaluate((node) => node.getBoundingClientRect().height / window.innerHeight)

  async function drag(page: Page, by: number) {
    const box = (await page.locator('.plan-agent-sheet-handle').boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + 8)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + 8 + by, { steps: 60 })
    await page.mouse.up()
  }

  test('the pane takes the lower half, goes to full height, and closes by a drag', async ({ page }) => {
    await load(page)
    await toggle(page).tap()
    await expect.poll(() => height(page)).toBeCloseTo(0.5, 1)
    // The keyboard stays away until the person asks for it.
    await expect(page.getByLabel('Add a message')).not.toBeFocused()
    // The end of the plan can be scrolled clear of the pane.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const clear = await page.evaluate(
      () => document.querySelector('.plan-document')!.getBoundingClientRect().bottom <= document.querySelector('.plan-agent-pane')!.getBoundingClientRect().top,
    )
    expect(clear).toBe(true)

    await drag(page, -200)
    await expect.poll(() => height(page)).toBeGreaterThan(0.75)
    await drag(page, 200)
    await expect.poll(() => height(page)).toBeCloseTo(0.5, 1)
    await page.locator('.plan-agent-sheet-handle').tap()
    await expect.poll(() => height(page)).toBeGreaterThan(0.75)
    await drag(page, 460)
    await expect(pane(page)).toBeHidden()
    await expect(toggle(page)).toBeVisible()
  })

  test('every corner button can be pressed, and a side chosen on a desktop is not used', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('living-plan-messages-pane', JSON.stringify({ open: true, side: 'left', width: 400 })))
    for (const size of [{ width: 430, height: 900 }, { width: 390, height: 780 }, { width: 360, height: 700 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(size)
      await load(page)
      await expect(pane(page)).toBeHidden()
      for (const selector of ['.review-bar button', '.plan-agent-toggle', '.plan-grab-toggle', '.plan-approve-button', '.plan-toc-toggle']) {
        await expect(page.locator(selector).first()).toBeVisible()
      }
      const overlaps = await page.evaluate(() => {
        const boxes = ['.review-bar button', '.plan-agent-toggle', '.plan-grab-toggle', '.plan-approve-button', '.plan-toc-toggle'].map(
          (selector) => ({ selector, box: document.querySelector(selector)!.getBoundingClientRect() }),
        )
        return boxes.flatMap((one, index) =>
          boxes
            .slice(index + 1)
            .filter(({ box }) => box.left < one.box.right && box.right > one.box.left && box.top < one.box.bottom && box.bottom > one.box.top)
            .map((other) => `${one.selector} ${other.selector}`),
        )
      })
      expect(overlaps).toEqual([])
    }
  })

  test('a new reply leaves every corner button free on the smallest phone', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await load(page)
    await newReply(page, 'Phone question')
    const box = (await toggle(page).boundingBox())!
    for (const selector of ['.review-bar button', '.plan-corner-actions', '.plan-toc-toggle']) {
      const other = (await page.locator(selector).first().boundingBox())!
      const apart = other.x >= box.x + box.width || other.x + other.width <= box.x || other.y >= box.y + box.height || other.y + other.height <= box.y
      expect(apart, selector).toBe(true)
    }
  })
})
