/**
 * When the local service's Progress page refreshes: while its window has focus and saw a pointer,
 * key or wheel event in the last few minutes. The hosted pages have no timer. Their host tells them
 * when a plan changed (client/liveAccount.ts).
 */

/** Coming back to a page with rows this old reads at once. */
export const RETURN_REFRESH_MS = 60_000

/** Focused but untouched this long counts as away. */
export const DASHBOARD_IDLE_MS = 5 * 60_000

/** True while the window has focus and was used recently. */
export function dashboardActive(state: { focused: boolean; lastActivityAt: number; now: number }): boolean {
  return state.focused && state.now - state.lastActivityAt < DASHBOARD_IDLE_MS
}

/** Coming back reads again only when the rows on screen are old. */
export function refreshOnReturn(dataUpdatedAt: number, now: number): boolean {
  return now - dataUpdatedAt >= RETURN_REFRESH_MS
}
