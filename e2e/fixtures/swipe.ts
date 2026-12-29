import type { Page } from '@playwright/test'

/** Moves a finger up the screen by `distance`, so the page scrolls down, or the other way when negative. */
export async function swipe(page: Page, distance: number, x = 6): Promise<void> {
  const client = await page.context().newCDPSession(page)
  // From the side the finger leaves, so that a long way fits on the screen.
  const from = distance > 0 ? 580 : 120
  const steps = 12
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
    client.send('Input.dispatchTouchEvent', { type, touchPoints: y === undefined ? [] : [{ x, y }] })
  await touch('touchStart', from)
  for (let step = 1; step <= steps; step += 1) {
    await touch('touchMove', Math.round(from - (distance * step) / steps))
    await page.waitForTimeout(16)
  }
  await touch('touchEnd')
  await client.detach()
}
