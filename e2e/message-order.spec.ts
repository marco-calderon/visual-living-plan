import { expect, test, type Page } from '@playwright/test'
import { useOwnPlanServer } from './fixtures/ownServer'

// Messages read like a chat: oldest at the top, the newest next to the box it was typed in.

useOwnPlanServer(9517, 'review')

const panel = (page: Page) => page.getByRole('region', { name: 'Messages sent to the agent' })
const list = (page: Page) => page.locator('.plan-agent-messages')
const box = (page: Page) => page.getByLabel('Add a message')
const bubbles = (page: Page, root = '.plan-agent-chat') =>
  page.locator(`${root} .plan-bubble-content`).evaluateAll((nodes) => nodes.map((node) => node.textContent?.trim()))
const fromBottom = (page: Page, selector = '.plan-agent-messages') =>
  page.locator(selector).evaluate((node) => Math.round(node.scrollHeight - node.clientHeight - node.scrollTop))

type OfflineWindow = Window & { __livingPlanOffline?: { available?: boolean; hydrated?: boolean } }

/**
 * Opens the plan and waits for its live stream and its device store. A reply that reaches the page
 * with the store's first copy is not new to it, so it would not open the panel.
 */
async function open(page: Page) {
  await page.goto('/')
  await expect(page.locator('body')).toHaveAttribute('data-plan-connection', 'open')
  await page.waitForFunction(() => {
    const store = (window as OfflineWindow).__livingPlanOffline
    return Boolean(store?.available && store.hydrated)
  })
}

async function openTray(page: Page) {
  await page.locator('.plan-agent-toggle').click()
  await expect(panel(page)).toBeVisible()
}

async function closeTray(page: Page) {
  await page.getByRole('button', { name: 'Close messages' }).click()
  await expect(panel(page)).toBeHidden()
}

async function send(page: Page, text: string) {
  await box(page).fill(text)
  await box(page).press('Control+Enter')
  await expect(box(page)).toHaveValue('')
}

async function post(page: Page, text: string, partId = 'review:message', kind = 'message'): Promise<string> {
  const response = await page.request.post('/api/comments', { data: { partId, kind, text } })
  expect(response.ok()).toBeTruthy()
  return ((await response.json()) as { comment: { id: string } }).comment.id
}

async function reply(page: Page, id: string, text: string) {
  expect((await page.request.post(`/api/comments/${id}/reply`, { data: { text } })).ok()).toBeTruthy()
}

for (const size of [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'phone', width: 390, height: 780 },
]) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height } })

    test('messages read oldest first, live and after a reload', async ({ page }) => {
      await open(page)
      await openTray(page)
      const created = page.waitForResponse((response) => response.url().endsWith('/api/comments') && response.ok())
      await send(page, 'First message')
      const first = ((await (await created).json()) as { comment: { id: string } }).comment.id
      await send(page, 'Second message')
      await send(page, 'Third message')
      await reply(page, first, 'Reply one')
      await reply(page, first, 'Reply two')

      const expected = ['First message', 'Reply one', 'Reply two', 'Second message', 'Third message']
      await expect.poll(() => bubbles(page)).toEqual(expected)
      await page.reload()
      await expect.poll(() => bubbles(page)).toEqual(expected)
    })

    test('the list opens on the newest message and follows it until the person scrolls up', async ({ page }) => {
      const ids: string[] = []
      for (let index = 1; index <= 12; index += 1) ids.push(await post(page, `Message ${index}`))
      await open(page)
      await openTray(page)
      expect(await list(page).evaluate((node) => node.scrollHeight - node.clientHeight)).toBeGreaterThan(100)
      expect(await fromBottom(page)).toBe(0)

      await post(page, 'Message 13')
      await expect(page.getByText('Message 13', { exact: true })).toBeInViewport()

      // Reading further up: nothing that arrives moves the list.
      await list(page).evaluate((node) => {
        node.scrollTop = 0
      })
      await expect.poll(() => fromBottom(page)).toBeGreaterThan(100)
      await reply(page, ids[11]!, 'Late reply')
      await post(page, 'Message 14')
      await expect.poll(() => bubbles(page)).toContain('Message 14')
      expect(await list(page).evaluate((node) => node.scrollTop)).toBe(0)

      // Sending comes back down.
      await send(page, 'My own message')
      await expect(page.getByText('My own message', { exact: true })).toBeInViewport()
      expect(await fromBottom(page)).toBe(0)
    })

    test('a reply stays when an older copy of the plan arrives after it', async ({ page }) => {
      const id = await post(page, 'First message')
      let release = () => {}
      const released = new Promise<void>((resolve) => {
        release = resolve
      })
      let held = false
      await page.route('**/api/snapshot', async (route) => {
        const response = await route.fetch()
        if (!held) {
          held = true
          await released
        }
        await route.fulfill({ response })
      })
      await open(page)
      await expect.poll(() => held).toBe(true)
      await reply(page, id, 'Reply during the refresh')
      await expect(page.locator('.plan-agent-new')).toBeAttached()
      const arrived = page.waitForResponse('**/api/snapshot')
      release()
      await arrived
      await openTray(page)
      await page.waitForTimeout(800)
      expect(await bubbles(page)).toEqual(['First message', 'Reply during the refresh'])
    })

    test('a reply above the reading place does not move what the person reads', async ({ page }) => {
      const ids: string[] = []
      for (let index = 1; index <= 14; index += 1) ids.push(await post(page, `Message ${index}`))
      await open(page)
      await openTray(page)
      const top = () => page.getByText('Message 8', { exact: true }).evaluate((node) => Math.round(node.getBoundingClientRect().top))
      await list(page).evaluate((node) => {
        const message = [...node.querySelectorAll('.plan-agent-turn')][7] as HTMLElement
        node.scrollTop = message.offsetTop
      })
      await expect(page.getByText('Message 8', { exact: true })).toBeInViewport()
      await page.waitForTimeout(250)
      const before = await top()
      await reply(page, ids[0]!, 'Reply above')
      await expect.poll(() => bubbles(page)).toContain('Reply above')
      expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1)
    })

    test('the list stays on the newest message while the window shrinks', async ({ page }) => {
      for (let index = 1; index <= 12; index += 1) await post(page, `Message ${index}`)
      await open(page)
      await openTray(page)
      for (const height of [700, 660, 620, 580, 540, 500]) await page.setViewportSize({ width: size.width, height })
      await expect.poll(() => fromBottom(page)).toBe(0)
      await post(page, 'Message 13')
      await expect(page.getByText('Message 13', { exact: true })).toBeInViewport()
    })

    test('a new reply is in view when the pane opens, also under an old message', async ({ page }) => {
      const ids: string[] = []
      for (let index = 1; index <= 12; index += 1) ids.push(await post(page, `Message ${index}`))
      await open(page)
      await expect(page.locator('.plan-agent-toggle')).toHaveAccessibleName(/, 12 in total/)
      await reply(page, ids[0]!, 'Reply to the oldest')
      await expect(page.locator('.plan-agent-new')).toBeAttached()
      await expect(panel(page)).toBeHidden()
      await openTray(page)
      await expect(page.getByText('Reply to the oldest')).toBeInViewport({ ratio: 1 })

      // The next time it opens, it is on the newest message again.
      await closeTray(page)
      await openTray(page)
      await expect(page.getByText('Message 12', { exact: true })).toBeInViewport()
      expect(await fromBottom(page)).toBe(0)
    })

    test('the comment box on a plan part reads oldest first and opens on the newest', async ({ page }) => {
      await open(page)
      const part = page.locator('[data-plan-part]').filter({ hasText: 'Redis dependency' }).first()
      const partId = (await part.getAttribute('data-plan-part'))!
      const kind = (await part.getAttribute('data-plan-kind'))!
      const texts = Array.from({ length: 8 }, (_, index) => `Part comment ${index + 1}`)
      let last = ''
      for (const text of texts) last = await post(page, text, partId, kind)
      await expect(page.locator('.plan-agent-toggle')).toHaveAccessibleName(new RegExp(`, ${texts.length} in total`))
      await reply(page, last, 'Part reply')

      const chat = page.locator('.plan-comment-chat')
      await expect(chat).toBeVisible()
      await expect.poll(() => bubbles(page, '.plan-comment-chat')).toEqual([...texts, 'Part reply'])
      await expect(chat.getByText('Part reply')).toBeInViewport()
      expect(await fromBottom(page, '.plan-comment-chat')).toBe(0)

      await page.getByLabel('Message for the agent').fill('One more')
      await page.getByLabel('Message for the agent').press('Control+Enter')
      await expect(chat.getByText('One more')).toBeInViewport()
      expect(await fromBottom(page, '.plan-comment-chat')).toBe(0)
    })

    test('a comment marked addressed stays so while the host has not answered', async ({ page }) => {
      await open(page)
      const part = page.locator('[data-plan-part]').filter({ hasText: 'Redis dependency' }).first()
      const partId = (await part.getAttribute('data-plan-part'))!
      const kind = (await part.getAttribute('data-plan-kind'))!
      const id = await post(page, 'Part comment', partId, kind)
      await reply(page, id, 'Part reply')
      let release = () => {}
      const released = new Promise<void>((resolve) => {
        release = resolve
      })
      await page.route('**/address', async (route) => {
        await released
        await route.continue()
      })
      const address = page.getByRole('button', { name: 'Mark addressed' })
      await address.click()
      await expect(address).toHaveCount(0)
      // A refresh now brings the host's copy, which is not addressed yet.
      await page.evaluate(() => (window as unknown as { __livingPlanOffline: { syncPlan: () => Promise<void> } }).__livingPlanOffline.syncPlan())
      await page.waitForTimeout(500)
      await expect(address).toHaveCount(0)
      release()
      await page.waitForResponse('**/address')
      await page.waitForTimeout(500)
      await expect(address).toHaveCount(0)
    })

    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      test(`a reply to a middle comment is in view when it opens the comment box, motion ${reducedMotion}`, async ({ page }) => {
        await page.emulateMedia({ reducedMotion })
        await open(page)
        const part = page.locator('[data-plan-part]').filter({ hasText: 'Redis dependency' }).first()
        const partId = (await part.getAttribute('data-plan-part'))!
        const kind = (await part.getAttribute('data-plan-kind'))!
        const ids: string[] = []
        for (let index = 1; index <= 12; index += 1) ids.push(await post(page, `Part comment ${index}`, partId, kind))
        await expect(page.locator('.plan-agent-toggle')).toHaveAccessibleName(/, 12 in total/)
        await reply(page, ids[6]!, 'Middle reply')
        const chat = page.locator('.plan-comment-chat')
        await expect(chat.getByText('Middle reply')).toBeInViewport()
        // Focus lands after the popover opens, and must not scroll the list.
        await page.waitForTimeout(400)
        await expect(chat.getByText('Middle reply')).toBeInViewport()
        expect(await page.evaluate(() => document.activeElement?.className)).toBe('plan-comment-chat')
      })
    }
  })
}

test('messages written offline stay last when the device clock is behind', async ({ page, context }) => {
  await page.addInitScript(() => {
    const now = Date.now.bind(Date)
    Date.now = () => now() - 600_000
  })
  await post(page, 'Sent one')
  await post(page, 'Sent two')
  await open(page)
  await openTray(page)
  await context.setOffline(true)
  await send(page, 'Offline one')
  await send(page, 'Offline two')
  const expected = ['Sent one', 'Sent two', 'Offline one', 'Offline two']
  await expect.poll(() => bubbles(page)).toEqual(expected)

  await context.setOffline(false)
  // The host has both once it lists them, so the page no longer shows its own placeholders.
  await expect.poll(async () => (await page.request.get('/')).text()).toContain('Offline two')
  await expect.poll(() => bubbles(page)).toEqual(expected)
})
