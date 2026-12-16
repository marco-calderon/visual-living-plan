/**
 * How often the hosted dashboard refreshes. Each refresh reads D1, which bills every row it reads,
 * so the dashboard refreshes only while its window has focus, and not often: plan pages update
 * live over their own socket, and the dashboard refreshes once more when focus returns.
 */
export const DASHBOARD_POLL_MS = 30_000

/** The refresh interval for React Query, or false to stop refreshing. */
export function dashboardPollInterval(state: { online: boolean; focused: boolean }): number | false {
  return state.online && state.focused ? DASHBOARD_POLL_MS : false
}
