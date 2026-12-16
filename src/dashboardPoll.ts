/**
 * When the hosted dashboard refreshes. Each refresh reads D1, which bills every row it reads, so
 * the dashboard refreshes once a minute and only while someone is using it: its window has focus
 * and saw a pointer, key or wheel event in the last few minutes. Plan pages update live over their
 * own socket, and the Refresh button reads at once.
 */
export const DASHBOARD_POLL_MS = 60_000

/** Focused but untouched this long counts as away. */
export const DASHBOARD_IDLE_MS = 5 * 60_000

/** True while the window has focus and was used recently. */
export function dashboardActive(state: { focused: boolean; lastActivityAt: number; now: number }): boolean {
  return state.focused && state.now - state.lastActivityAt < DASHBOARD_IDLE_MS
}

/** The refresh interval for React Query, or false to stop refreshing. */
export function dashboardPollInterval(state: { online: boolean; active: boolean }): number | false {
  return state.online && state.active ? DASHBOARD_POLL_MS : false
}

/** Coming back reads again only when the rows on screen are a full interval old. */
export function refreshOnReturn(dataUpdatedAt: number, now: number): boolean {
  return now - dataUpdatedAt >= DASHBOARD_POLL_MS
}
