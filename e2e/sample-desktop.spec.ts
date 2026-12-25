import { expect, test } from '@playwright/test'
import { useOwnPlanServer } from './fixtures/ownServer.ts'
import { planToast } from './fixtures/toast.ts'

// Counts and checks the plan as it is on disk, so it does not share a server with other specs.
useOwnPlanServer(9483)

test.describe.configure({ mode: 'serial' })

test('sample plan works on a desktop viewport', async ({ page }) => {
  await page.goto('/')
  const details = page.getByRole('button', { name: 'Plan details' })
  const title = page.locator('#plan-title')
  const summary = page.locator('#plan-card .lede')
  await expect(details).toHaveAttribute('aria-expanded', 'false')
  await expect(title).toBeVisible()
  await expect(title).toHaveText('Rate limiting rollout')
  await expect(summary).toBeHidden()
  await details.click()
  await expect(details).toHaveAttribute('aria-expanded', 'true')
  await expect(title).toBeVisible()
  await expect(summary).toBeVisible()
  await expect(summary).toContainText('Add a sliding-window limiter at the API gateway')
  await expect(page.locator('[data-plan-mode-chip]')).toHaveText('watch')
  await page.keyboard.press('Escape')
  await expect(summary).toBeHidden()
  await expect(title).toBeVisible()

  await test.step('plan text, diagram, code, and diff', async () => {
    await expect(page.getByRole('heading', { name: 'Implement gateway middleware' })).toBeVisible()
    await expect(page.getByText('risk · Redis dependency')).toBeVisible()
    await expect(page.getByText('Middleware behind a flag')).toBeVisible()
    const diagram = page.locator('#plan-design .mermaid-diagram')
    await expect(diagram.getByRole('toolbar', { name: 'Diagram controls' })).toBeVisible()
    await expect(diagram.getByRole('button', { name: 'Zoom out' })).toBeVisible()
    await expect(diagram.getByRole('button', { name: 'Zoom in' })).toBeVisible()
    await expect(diagram.getByRole('button', { name: 'Reset view' })).toBeVisible()
    await expect(diagram.getByRole('button', { name: 'Maximize diagram' })).toBeVisible()
    await expect(page.getByRole('img', { name: 'Diagram' }).first()).toBeVisible()
    await expect(page.getByText('export function gate')).toBeVisible()
    await expect(page.getByText('Retry-After').first()).toBeVisible()
  })

  await test.step('plans list without a shared registry', async () => {
    await page.getByRole('button', { name: 'Plans' }).click()
    await expect(page.getByText('Started without the shared registry.')).toBeVisible()
    await page.keyboard.press('Escape')
  })

  await test.step('choice, form, questions, and approval', async () => {
    const open = page.getByRole('radio', { name: /Fail open/ })
    await open.click()
    await expect(open).toBeChecked()
    await expect(page.getByText('Selected: Fail open')).toBeVisible()
    await expect.poll(async () => {
      const payload = await page.request.get('/api/plan')
      const body = (await payload.json()) as { responses?: Record<string, { optionId?: string }> }
      return body.responses?.['fail-mode']?.optionId
    }).toBe('open')
    await page.reload()
    await expect(page.getByRole('radio', { name: /Fail open/ })).toBeChecked()
    await expect(page.getByText('Selected: Fail open')).toBeVisible()

    const limits = page.locator('form[data-form-id="limits"]')
    await limits.locator('input[name="max_rps"]').fill('80')
    await limits.getByRole('combobox', { name: /Initial rollout percentage/ }).click()
    await page.getByRole('option', { name: '25', exact: true }).click()
    await limits.getByRole('button', { name: 'Submit' }).click()
    await expect(page.locator('[data-state-for="limits"]')).toHaveText('Submitted')

    const notes = page.locator('form[data-questions-id="rollout-notes"]')
    await notes.locator('textarea').nth(0).fill('Staging first')
    await notes.locator('textarea').nth(1).fill('Extend the gateway dashboard')
    await notes.getByRole('button', { name: 'Send answers' }).click()
    await expect(page.locator('[data-state-for="rollout-notes"]')).toHaveText('Answers sent')

    const approval = page.locator('[data-interaction-id="proceed-implement"]')
    await approval.locator('textarea').fill('Limits look right')
    await approval.getByRole('button', { name: 'Approve' }).click()
    await expect(approval.locator('[data-state-for="proceed-implement"]')).toHaveText('Approved')
  })

  await test.step('workflow canvas jumps back to the plan', async () => {
    await page.getByRole('tab', { name: 'Workflow' }).click()
    const workflow = page.locator('[data-tab-panel="workflow"]')
    await expect(workflow.getByText('Confirm limiter design').first()).toBeVisible()
    await workflow.getByRole('button', { name: 'Plan · Confirm limiter design' }).click()
    await expect(page.getByRole('tab', { name: 'Plan' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#plan-design')).toBeVisible()
  })

  await test.step('settings accent and page width save', async () => {
    await page.getByRole('tab', { name: 'Settings' }).click()
    await page.getByRole('button', { name: 'Sky accent' }).click()
    await expect(page.locator('#theme-accent-hex')).toHaveText('#0369a1')
    await expect(page.locator('html')).toHaveAttribute('data-accent', '#0369a1')
    await expect(planToast(page)).toHaveText('Accent saved')

    await expect(page.locator('html')).toHaveAttribute('data-layout', 'default')
    await expect(page.locator('.shell')).toHaveCSS('width', '720px')
    await expect(page.getByRole('radio', { name: 'Narrow' })).toHaveCount(0)
    await page.getByRole('radio', { name: 'Wide' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'wide')
    await expect(page.locator('.shell')).toHaveCSS('width', '1120px')
    await expect(planToast(page)).toHaveText('Wide width')
    await page.getByRole('radio', { name: 'Full' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'full')
    await expect(planToast(page)).toHaveText('Full width')
    const fullWidths = await page.evaluate(() => {
      const shell = document.querySelector('.shell')
      return {
        shell: shell ? shell.getBoundingClientRect().width : 0,
        client: document.documentElement.clientWidth,
        column: getComputedStyle(document.documentElement).getPropertyValue('--page-column').trim(),
      }
    })
    expect(fullWidths.column).toBe('100%')
    expect(fullWidths.shell).toBeGreaterThan(1120)
    expect(fullWidths.client - fullWidths.shell).toBeGreaterThan(16)
    expect(fullWidths.client - fullWidths.shell).toBeLessThan(48)
    await page.getByRole('tab', { name: 'Plan' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'full')
    await page.getByRole('tab', { name: 'Workflow' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'full')
    const workflowShell = await page.locator('.shell').evaluate((node) => node.getBoundingClientRect().width)
    expect(Math.abs(workflowShell - fullWidths.shell)).toBeLessThan(1)
    await page.getByRole('tab', { name: 'Settings' }).click()
    // exact: the diff theme list has a "GitHub Light Default" option too.
    await page.getByRole('radio', { name: 'Default', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-layout', 'default')
    await expect(page.locator('.shell')).toHaveCSS('width', '720px')
    await expect(planToast(page)).toHaveText('Default width')
  })

  await test.step('settings syntax theme saves', async () => {
    await page.getByRole('tab', { name: 'Settings' }).click()
    const light = page.getByRole('radiogroup', { name: 'Light syntax themes' })
    await expect(light.getByRole('radio', { name: 'Pierre Light', exact: true })).toHaveAttribute('aria-checked', 'true')
    const soft = light.getByRole('radio', { name: 'Pierre Light Soft', exact: true })
    // Each option carries the light and dark pair it saves.
    const next = await soft.getAttribute('data-diffs-theme')
    expect(next).toBeTruthy()
    await soft.click()
    await expect(page.locator('html')).toHaveAttribute('data-diffs-theme', next ?? '')
    await expect(soft).toHaveAttribute('aria-checked', 'true')
    await expect(planToast(page)).toHaveText('Diff theme saved')
  })

  await test.step('comment on a plan part', async () => {
    await page.getByRole('tab', { name: 'Plan' }).click()
    await page.getByRole('button', { name: 'Turn comments on' }).click()
    await expect(page.getByRole('button', { name: 'Turn comments off' })).toHaveAttribute('aria-pressed', 'true')
    await page.getByText('risk · Redis dependency').click()
    const message = page.getByRole('textbox', { name: 'Message for the agent' })
    await expect(message).toBeVisible()
    await message.fill('Call out the fail-open choice in the runbook')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    // A sent comment marks its part, and the mark follows the part on screen. The mark opens the thread.
    await page.locator('[data-plan-part="callout:redis-dependency/label"]').evaluate((node) => node.scrollIntoView({ block: 'center' }))
    await page.getByRole('button', { name: '1 unaddressed comment' }).click()
    const thread = page.getByRole('dialog', { name: 'risk · Redis dependency' })
    await expect(thread.getByText('Call out the fail-open choice in the runbook')).toBeVisible()
    await page.keyboard.press('Escape')
    // The run started next moves the revision, and a mode change still on its way would be refused as stale.
    const modeSaved = page.waitForResponse((response) => response.url().endsWith('/api/mode'))
    await page.getByRole('button', { name: 'Turn comments off' }).click()
    await modeSaved
  })

  await test.step('live execution locks the plan, then unlocks', async () => {
    // The open page follows a start and a stop in place. It does not reload.
    await page.evaluate(() => ((window as unknown as { __sameDocument: boolean }).__sameDocument = true))
    const startResponse = await page.request.post('/api/execution/start', {
      data: { step: 'Implement middleware', detail: 'Editing gateway.ts' },
    })
    expect(startResponse.ok()).toBeTruthy()
    const liveWorkflow = page.locator('[data-tab-panel="workflow"]')
    await expect(page.getByRole('tab', { name: 'Workflow' })).toHaveAttribute('aria-selected', 'true')
    await expect(liveWorkflow.getByText('Implement gateway middleware').first()).toBeVisible()
    await expect(page.locator('.plan-status-chip [data-plan-status-label]')).toHaveText('Executing')
    await page.getByRole('tab', { name: 'Plan' }).click()
    await expect(page.getByText('Execution is live')).toBeVisible()

    const stopResponse = await page.request.post('/api/execution/stop')
    expect(stopResponse.ok()).toBeTruthy()
    await expect(page.getByText('Execution is live')).toBeHidden()
    // Work on the plan has started and no step failed, so the stopped run leaves it paused.
    await expect(page.locator('.plan-status-chip [data-plan-status-label]')).toHaveText('Paused')
    expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)).toBe(true)
    await page.getByRole('button', { name: 'Plan details' }).click()
    await expect(page.locator('[data-plan-mode-chip]')).toHaveText('watch')
    await page.keyboard.press('Escape')
  })

  await page.getByRole('tab', { name: 'Plan' }).click()
  await page.screenshot({ path: test.info().outputPath('sample-desktop-plan.png'), fullPage: true })
  await page.getByRole('tab', { name: 'Workflow' }).click()
  await expect(page.locator('[data-tab-panel="workflow"]').getByText('Confirm limiter design').first()).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('sample-desktop-workflow.png') })
})
