/**
 * The accessible name of a chart. A plan can leave out `ariaLabel`, and the chart library throws
 * without one, which takes the whole plan off the page. The title names the chart then, or else its kind.
 */
export function chartLabel(ariaLabel: unknown, title: unknown, kind: string): string {
  for (const value of [ariaLabel, title]) {
    if (typeof value !== 'string' && typeof value !== 'number') continue
    const text = String(value).trim()
    if (text) return text
  }
  return kind
}
