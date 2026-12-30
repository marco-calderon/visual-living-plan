import { devices, expect, test, type BrowserContext, type Page } from '@playwright/test'
import { randomBytes } from 'node:crypto'
import { request } from 'node:http'
import { swipe } from './fixtures/swipe'
import { startHostedServer, type HostedServer } from './fixtures/hostedServer'
import { showAllPlans } from '../test/showAllPlans.ts'

let server: HostedServer

test.beforeAll(async () => {
  test.setTimeout(240_000)
  server = await startHostedServer('live-plans', 9499, {})
})

test.afterAll(async () => {
  await server?.stop()
})

test.use({ serviceWorkers: 'block' })

const CHANGES = /\/api\/account\/changes/

async function signUp(context: BrowserContext, name: string): Promise<void> {
  await showAllPlans(context)
  const response = await context.request.post(`${server.url}/api/auth/sign-up/email`, {
    headers: { origin: server.url },
    data: { name, email: `${name.toLowerCase()}-${Date.now()}@example.com`, password: 'invented-password-1' },
  })
  expect(response.ok(), await response.text()).toBe(true)
}

const source = (title: string, status: string) => `---
title: ${title}
project: Garden
---

# ${title}

<phase id="beds" title="Build the beds" status="${status}">
Four beds along the south wall.
</phase>

<phase id="seeds" title="Sow the seeds" status="pending">
Basil first.
</phase>
`

type Plan = { id: string; token: string }

async function publish(context: BrowserContext, title: string, status = 'pending', id?: string): Promise<Plan> {
  const response = await context.request.post(`${server.url}/api/plans`, {
    data: { title, mode: 'watch', markdown: source(title, status), ...(id ? { cloudId: id } : {}) },
  })
  expect(response.ok(), await response.text()).toBe(true)
  return ((await response.json()) as { plan: Plan }).plan
}

/** Opens a page and waits until its live connection has settled. `reads` counts its reads of the plans. */
async function open(context: BrowserContext, path: string): Promise<{ page: Page; reads: () => number }> {
  const page = await context.newPage()
  let reads = 0
  page.on('request', (request) => {
    if (CHANGES.test(request.url())) reads += 1
  })
  const live = page.waitForEvent('websocket', (socket) => socket.url().endsWith('/api/account/live'))
  await page.goto(`${server.url}${path}`)
  await (await live).waitForEvent('framereceived')
  await expect.poll(() => reads).toBeGreaterThan(0)
  await settled(() => reads)
  return { page, reads: () => reads }
}

async function settled(reads: () => number): Promise<void> {
  let before = -1
  await expect(async () => {
    const now = reads()
    const same = now === before
    before = now
    expect(same).toBe(true)
  }).toPass({ intervals: [1200] })
}

/** Waits on a plan as an agent does. A page's WebSocket cannot send the plan's bearer. Returns a function that hangs up. */
function connectAgent(plan: Plan): Promise<() => void> {
  return new Promise((done, fail) => {
    const asked = request(`${server.url}/plans/${plan.id}/api/agent-events`, {
      headers: {
        authorization: `Bearer ${plan.token}`,
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': randomBytes(16).toString('base64'),
      },
    })
    asked.once('upgrade', (_response, socket) => done(() => socket.destroy()))
    asked.once('response', (response) => fail(new Error(`the agent was refused: ${response.statusCode}`)))
    asked.once('error', fail)
    asked.end()
  })
}

const row = (page: Page, title: string) => page.locator('.dash-list li', { has: page.getByRole('link', { name: title }) }).last()

test('open pages show each change of a plan by themselves, and read nothing while no plan changes', async ({ context }) => {
  test.setTimeout(90_000)
  await signUp(context, 'Olive')
  const first = await publish(context, 'Herb garden')
  const dashboard = await open(context, '/dashboard')
  const progress = await open(context, '/dashboard')
  for (const { page } of [dashboard, progress]) await expect(page.getByRole('link', { name: 'Herb garden' })).toBeVisible()

  // Another agent publishes a plan.
  const second = await publish(context, 'Orchard paths')
  for (const { page } of [dashboard, progress]) await expect(page.getByRole('link', { name: 'Orchard paths' })).toBeVisible()

  // A step finishes, with the plan's own bearer, as an agent does it.
  const steps = progress.page.locator('.dash-list')
  const before = await steps.innerText()
  const updated = await context.request.put(`${server.url}/plans/${first.id}/source`, {
    headers: { authorization: `Bearer ${first.token}` },
    data: { markdown: source('Herb garden in spring', 'done'), revision: 0, title: 'Herb garden in spring' },
  })
  expect(updated.ok(), await updated.text()).toBe(true)
  for (const { page } of [dashboard, progress]) await expect(page.getByRole('link', { name: 'Herb garden in spring' })).toBeVisible()
  await expect(row(dashboard.page, 'Herb garden in spring')).toContainText('1 of 2')
  expect(await steps.innerText()).not.toBe(before)

  // An agent connects to the plan, then leaves.
  const working = progress.page.getByRole('button', { name: /^Working/ })
  await expect(working).toHaveText(/0$/)
  const leave = await connectAgent(second)
  await expect(working).toHaveText(/1$/)
  leave()
  await expect(working).toHaveText(/0$/)

  // Deleted from another device.
  const deleted = await context.request.delete(`${server.url}/api/account/plans/${second.id}`)
  expect(deleted.ok()).toBe(true)
  for (const { page } of [dashboard, progress]) await expect(page.getByRole('link', { name: 'Orchard paths' })).toHaveCount(0)

  await settled(dashboard.reads)
  await settled(progress.reads)
  const reads = [dashboard.reads(), progress.reads()]
  await dashboard.page.waitForTimeout(5000)
  expect([dashboard.reads(), progress.reads()]).toEqual(reads)
})

test('a page that lost its connection catches up when it returns', async ({ browser }) => {
  // One person, two devices.
  const context = await browser.newContext({ serviceWorkers: 'block' })
  await signUp(context, 'Pine')
  await publish(context, 'Compost bins')
  const state = await context.storageState()
  const other = await browser.newContext({ serviceWorkers: 'block', storageState: state })
  const { page } = await open(context, '/dashboard')
  await expect(page.getByRole('link', { name: 'Compost bins' })).toBeVisible()
  await context.setOffline(true)
  await publish(other, 'Rain barrels')
  await expect(page.locator('.dash-notice')).toContainText('Offline')
  await expect(page.getByRole('link', { name: 'Rain barrels' })).toHaveCount(0)
  await context.setOffline(false)
  await expect(page.getByRole('link', { name: 'Rain barrels' })).toBeVisible()
  await context.close()
  await other.close()
})

test('a change reaches only the pages of its account, and a signed-out page gets no connection', async ({ browser }) => {
  const owner = await browser.newContext({ serviceWorkers: 'block' })
  const neighbor = await browser.newContext({ serviceWorkers: 'block' })
  await signUp(owner, 'Rowan')
  await signUp(neighbor, 'Sage')
  await publish(neighbor, 'Quiet plan')
  const theirs = await open(neighbor, '/dashboard')
  const reads = theirs.reads()
  await publish(owner, 'Loud plan')
  await theirs.page.waitForTimeout(1500)
  expect(theirs.reads()).toBe(reads)

  const visitor = await browser.newContext()
  const page = await visitor.newPage()
  await page.goto(`${server.url}/login`)
  const answer = await page.evaluate(
    () =>
      new Promise((done) => {
        const socket = new WebSocket(`${location.origin.replace('http', 'ws')}/api/account/live`)
        socket.onopen = () => done('open')
        socket.onerror = () => done('refused')
      }),
  )
  expect(answer).toBe('refused')
  for (const context of [owner, neighbor, visitor]) await context.close()
})

type StoreWindow = Window & {
  __livingPlanOffline?: {
    hydrated?: boolean
    plan: (id: string) => unknown
    account: () => unknown
    catalog: () => unknown[]
    dashboard: (period: string) => unknown
  }
}

const stored = (page: Page) =>
  page.evaluate(() => {
    const store = (window as StoreWindow).__livingPlanOffline
    if (!store?.hydrated) return null
    return { account: Boolean(store.account()), catalog: store.catalog().length, plans: Boolean(store.dashboard('plans')) }
  })

test('logging out with one tab open leaves no plan or account in the device store', async ({ context }) => {
  await signUp(context, 'Fern')
  await publish(context, 'Secret garden')
  const { page } = await open(context, '/dashboard')
  await expect.poll(() => stored(page)).toEqual({ account: true, catalog: 1, plans: true })
  await page.getByRole('button', { name: 'Account menu' }).click()
  await page.getByRole('menuitem', { name: 'Log out' }).click()
  await page.waitForURL(/\/login/)
  await expect.poll(() => stored(page)).toEqual({ account: false, catalog: 0, plans: false })
})

for (const serviceWorkers of ['block', 'allow'] as const) {
  test(`Back after logging out shows no plan and stores none (service worker: ${serviceWorkers})`, async ({ browser }) => {
    const context = await browser.newContext({ serviceWorkers })
    await signUp(context, `Moss${serviceWorkers}`)
    const plan = await publish(context, 'Secret pond')
    const page = await context.newPage()
    const planStored = () =>
      page.evaluate((id) => {
        const store = (window as StoreWindow).__livingPlanOffline
        return store?.hydrated ? Boolean(store.plan(id)) : null
      }, plan.id)
    await page.goto(`${server.url}/plans/${plan.id}`)
    if (serviceWorkers === 'allow') {
      await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
      await page.reload()
    }
    await expect.poll(planStored).toBe(true)
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Log out' }).click()
    await page.waitForURL(/\/login/)
    await page.goBack()
    await expect(page).toHaveURL(/\/login\?next=/)
    await expect(page.getByText('Secret pond')).toHaveCount(0)
    await expect.poll(planStored).toBe(false)
    await context.close()
  })
}

test.describe('phone', () => {
  const { viewport, userAgent, isMobile, hasTouch } = devices['iPhone 13']
  test.use({ viewport, userAgent, isMobile, hasTouch })

  test('the bars leave on the way down and come back on the way up, on a plan and on the dashboard', async ({ context }) => {
    await signUp(context, 'Pia')
    const plan = await publish(context, 'Long borders')
    const page = await context.newPage()
    const shown = (selector: string) =>
      page.locator(selector).evaluate((node) => node.getBoundingClientRect().bottom > 0 && node.getBoundingClientRect().top < window.innerHeight)
    for (const { path, bars } of [
      { path: `/plans/${plan.id}`, bars: ['.titlebar', '.view-bar', '.plan-toc-toggle', '.plan-corner-actions'] },
      { path: '/dashboard', bars: ['.titlebar'] },
    ]) {
      await page.goto(`${server.url}${path}`)
      for (const bar of bars) await expect(page.locator(bar)).toBeVisible()
      // Room to scroll, whatever the page holds.
      await page.addStyleTag({ content: 'body { min-height: 3000px }' })
      await page.waitForLoadState('networkidle')
      await swipe(page, 400)
      for (const bar of bars) await expect.poll(() => shown(bar), `${path} ${bar}`).toBe(false)
      await swipe(page, -60)
      for (const bar of bars) await expect.poll(() => shown(bar), `${path} ${bar}`).toBe(true)
    }
  })
})
