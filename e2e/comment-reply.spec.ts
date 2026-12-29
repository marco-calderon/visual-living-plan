import { expect, test } from '@playwright/test'
import { useOwnPlanServer } from './fixtures/ownServer'

useOwnPlanServer(9519, 'watch')

// First: the Messages button is not on the page until the plan has a message.
test('the first reply marks the button when it arrives together with its message', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('body')).toHaveAttribute('data-plan-connection', 'open')
  await expect(page.locator('.plan-agent-toggle')).toHaveCount(0)
  // The page is busy while both arrive, so it handles them before it draws.
  await page.evaluate(() => {
    setTimeout(() => {
      const until = performance.now() + 1000
      while (performance.now() < until);
    })
  })
  const posted = await page.request.post('/api/comments', { data: { partId: 'review:message', kind: 'message', text: 'First message' } })
  const { comment } = (await posted.json()) as { comment: { id: string } }
  expect((await page.request.post(`/api/comments/${comment.id}/reply`, { data: { text: 'First answer' } })).ok()).toBeTruthy()
  await expect(page.locator('.plan-agent-new')).toBeAttached()

  // A reply that is there when the page loads is not new.
  await page.reload()
  await expect(page.locator('.plan-agent-toggle')).toHaveAccessibleName(/, 1 in total/)
})

test('an agent reply shows on the part thread and on the message tray', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('tab', { name: 'Plan' }).click()

  const part = page.locator('[data-plan-part]').filter({ hasText: 'Redis dependency' }).first()
  await expect(part).toBeVisible()
  const partId = await part.getAttribute('data-plan-part')
  const kind = await part.getAttribute('data-plan-kind')
  expect(partId).toBeTruthy()

  const posted = await page.request.post('/api/comments', {
    data: {
      partId,
      kind,
      excerpt: 'Redis dependency',
      text: 'Mention the timeout in the runbook.',
    },
  })
  expect(posted.ok()).toBeTruthy()
  const created = (await posted.json()) as { comment: { id: string } }

  const replied = await page.request.post(`/api/comments/${created.comment.id}/reply`, {
    data: { text: 'The timeout is called out in the runbook.' },
  })
  expect(replied.ok()).toBeTruthy()

  await expect(page.getByText('The timeout is called out in the runbook.')).toBeVisible()
  await expect
    .poll(() => part.evaluate((element) => element.closest('.block')?.classList.contains('change-applied') ?? false))
    .toBe(true)

  const trayPosted = await page.request.post('/api/comments', {
    data: { partId: 'review:message', kind: 'message', text: 'Keep the verdict bar up.' },
  })
  expect(trayPosted.ok()).toBeTruthy()
  const trayCreated = (await trayPosted.json()) as { comment: { id: string } }

  const trayReply = await page.request.post(`/api/comments/${trayCreated.comment.id}/reply`, {
    data: { text: 'The verdict bar stays up.' },
  })
  expect(trayReply.ok()).toBeTruthy()

  // A reply does not move the plan: it marks the button, and the pane opens on a press.
  await expect(page.locator('.plan-agent-new')).toBeAttached()
  await page.locator('.plan-agent-toggle').click()
  await expect(page.getByRole('region', { name: 'Messages sent to the agent' })).toBeVisible()
  await expect(page.getByText('The verdict bar stays up.')).toBeVisible()
})
