import { stripVTControlCharacters } from 'node:util'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { startHostedServer, type HostedServer } from './fixtures/hostedServer'

const TITLE = 'Harbor launch checklist'
const BODY = 'Paint the north pier'
const OWNER = 'Olive Owner'
const PLAN = 'harbor-plan-0001'
/** On the visitor's dashboard, with nothing in the plan storage. */
const EMPTY = 'empty-plan-0001'
const MISSING = 'missing-plan-0001'

type RouterWindow = Window & { __TSR_ROUTER__?: { navigate: (to: { href: string }) => Promise<void> } }

let server: HostedServer
let owner: BrowserContext
let visitor: BrowserContext

async function signUp(context: BrowserContext, name: string, email: string) {
  const response = await context.request.post(`${server.url}/api/auth/sign-up/email`, {
    headers: { origin: server.url },
    data: { name, email, password: 'invented-password-1' },
  })
  expect(response.ok(), await response.text()).toBe(true)
}

/** Opens a path without a page load, as a link inside the app does. */
async function navigateInside(page: Page, path: string) {
  await page.goto(`${server.url}/login`)
  await page.waitForFunction(() => Boolean((window as RouterWindow).__TSR_ROUTER__))
  await page.evaluate(() => ((window as Window & { __samePage?: boolean }).__samePage = true))
  await page.evaluate((href) => (window as RouterWindow).__TSR_ROUTER__!.navigate({ href }), path)
  expect(await page.evaluate(() => (window as Window & { __samePage?: boolean }).__samePage)).toBe(true)
}

/** Error-level logs the Worker printed after this point in its output. */
function errorLogs(from: number): string[] {
  return stripVTControlCharacters(server.output().slice(from)).split('\n').filter((line) => line.includes('[ERROR]'))
}

async function expectRefusal(page: Page, heading: string) {
  await expect(page.getByRole('heading', { name: heading })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Back to dashboard' })).toHaveAttribute('href', '/dashboard')
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  server = await startHostedServer('plan-refusals', 9496, {})
  // No service worker, so each answer comes from the server.
  owner = await browser.newContext({ serviceWorkers: 'block' })
  visitor = await browser.newContext({ serviceWorkers: 'block' })
  await signUp(owner, OWNER, 'olive@example.com')
  await signUp(visitor, 'Vera Visitor', 'vera@example.com')
  const registered = await owner.request.post(`${server.url}/api/plans`, {
    data: { cloudId: PLAN, title: TITLE, markdown: `# ${TITLE}\n\n${BODY}\n`, mode: 'watch' },
  })
  expect(registered.ok(), await registered.text()).toBe(true)
  await server.sql(
    `INSERT INTO plans (id, user_id, token, title, mode, status, started_at, heartbeat_at) SELECT '${EMPTY}', id, 'invented-token', 'Empty plan', 'watch', 'running', 1, 1 FROM user WHERE email = 'vera@example.com'`,
  )
})

test.afterAll(async () => {
  await owner?.close()
  await visitor?.close()
  await server?.stop()
})

const refusals = [
  { name: "another account's plan", path: `/plans/${PLAN}`, status: 403, heading: 'This plan belongs to another account' },
  { name: "a saved version of another account's plan", path: `/plans/${PLAN}/versions/1`, status: 403, heading: 'This plan belongs to another account' },
  { name: 'a plan that does not exist', path: `/plans/${MISSING}`, status: 404, heading: 'Plan not found' },
  { name: 'a version of a plan that does not exist', path: `/plans/${MISSING}/versions/1`, status: 404, heading: 'Version not found' },
  { name: 'a listed plan whose storage is empty', path: `/plans/${EMPTY}`, status: 404, heading: 'Plan not found' },
  { name: 'a version that is not saved', path: `/plans/${EMPTY}/versions/7`, status: 404, heading: 'Version not found' },
]

for (const { name, path, status, heading } of refusals) {
  test(`${name} answers ${status}`, async () => {
    const logs = server.output().length
    const page = await visitor.newPage()
    const response = await page.goto(`${server.url}${path}`)
    expect(response?.status()).toBe(status)
    const html = (await response?.text()) ?? ''
    for (const secret of [TITLE, BODY, OWNER, 'olive@example.com']) expect(html).not.toContain(secret)
    await expectRefusal(page, heading)

    const answer = page.waitForResponse((entry) => entry.url().includes('/_serverFn/'))
    await navigateInside(page, path)
    const inside = await answer
    expect(inside.status()).toBe(status)
    const sent = await inside.text()
    for (const secret of [TITLE, BODY, OWNER, 'olive@example.com']) expect(sent).not.toContain(secret)
    await expectRefusal(page, heading)
    expect(errorLogs(logs)).toEqual([])
    await page.close()
  })
}

test('the owner still opens the plan and its saved version', async () => {
  const page = await owner.newPage()
  for (const path of [`/plans/${PLAN}`, `/plans/${PLAN}/versions/1`]) {
    const response = await page.goto(`${server.url}${path}`)
    expect(response?.status()).toBe(200)
    await expect(page.locator('#plan-title')).toHaveText(TITLE)
    await navigateInside(page, path)
    await expect(page.locator('#plan-title')).toHaveText(TITLE)
  }
  await page.close()
})

test('a signed-out visitor goes to the login page', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  for (const path of [`/plans/${PLAN}`, `/plans/${PLAN}/versions/1`, `/plans/${MISSING}`]) {
    await page.goto(`${server.url}${path}`)
    const url = new URL(page.url())
    expect(url.pathname).toBe('/login')
    expect(url.searchParams.get('next')).toBe(path)
    await navigateInside(page, path)
    await expect.poll(() => new URL(page.url()).searchParams.get('next')).toBe(path)
  }
  await context.close()
})

test('another site cannot call the functions the pages use', async () => {
  const page = await owner.newPage()
  const call = page.waitForRequest((request) => request.url().includes('/_serverFn/'))
  await navigateInside(page, `/plans/${PLAN}`)
  const url = (await call).url()
  const answer = await owner.request.get(url, { headers: { origin: 'https://other.example', 'sec-fetch-site': 'cross-site', 'x-tsr-serverFn': 'true' } })
  expect(answer.status()).toBe(403)
  expect(await answer.text()).not.toContain(TITLE)
  await page.close()
})

test('the account menu opens over the Messages pane', async () => {
  const registered = await owner.request.post(`${server.url}/api/plans`, {
    data: { cloudId: 'harbor-plan-0002', title: 'Harbor review', markdown: `# Harbor review\n\n${BODY}\n`, mode: 'review' },
  })
  expect(registered.ok(), await registered.text()).toBe(true)
  const page = await owner.newPage()
  await page.goto(`${server.url}/plans/harbor-plan-0002`)
  await page.locator('.plan-agent-toggle').click()
  await expect(page.locator('#plan-agent-pane')).toHaveAttribute('data-side', 'right')
  await page.getByRole('button', { name: 'Account menu' }).click()
  // A trial click checks that nothing covers the item, without logging out.
  await page.getByRole('menuitem', { name: 'Log out' }).click({ trial: true })
  await page.close()
})

// Last: it breaks the database for the tests after it.
test('an unexpected failure still answers 500', async () => {
  await server.sql('ALTER TABLE plans RENAME TO plans_away')
  for (const [path, phrase] of [
    [`/plans/${PLAN}`, 'Plan page load failed'],
    [`/plans/${PLAN}/versions/1`, 'Plan version page load failed'],
  ] as const) {
    const logs = server.output().length
    const response = await owner.request.get(`${server.url}${path}`)
    expect(response.status()).toBe(500)
    await expect.poll(() => errorLogs(logs)).toHaveLength(1)
    expect(server.output().slice(logs)).toContain(phrase)

    const insideLogs = server.output().length
    const page = await owner.newPage()
    const answer = page.waitForResponse((entry) => entry.url().includes('/_serverFn/'))
    await navigateInside(page, path)
    expect((await answer).status()).toBe(500)
    await expect.poll(() => errorLogs(insideLogs)).toHaveLength(1)
    await page.close()
  }
  await server.sql('ALTER TABLE plans_away RENAME TO plans')
})

test('a refused mode change says why', async () => {
  const id = 'closed-plan-0001'
  const registered = await owner.request.post(`${server.url}/api/plans`, {
    data: { cloudId: id, title: 'Closed plan', markdown: '# Closed plan\n\nWords\n', mode: 'watch' },
  })
  expect(registered.ok(), await registered.text()).toBe(true)
  const page = await owner.newPage()
  await page.goto(`${server.url}/plans/${id}`)
  const toggle = page.locator('.plan-corner-actions button').first()
  await expect(toggle).toBeVisible()
  const closed = await owner.request.delete(`${server.url}/plans/${id}`, { headers: { origin: server.url } })
  expect(closed.ok(), await closed.text()).toBe(true)
  await toggle.click()
  await expect(page.getByRole('alert')).toHaveText('Could not change mode: This plan is closed.')
  await page.close()
})
