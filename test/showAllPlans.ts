/** The dashboard starts at today's plans. A test about something else starts at All, whatever the time of day. */
export function showAllPlans(target: { addInitScript(script: () => void): Promise<unknown> }): Promise<unknown> {
  return target.addInitScript(() => {
    try {
      if (!localStorage.getItem('living-plan-progress')) localStorage.setItem('living-plan-progress', JSON.stringify({ period: 'all' }))
    } catch {
      // A page without storage, such as about:blank.
    }
  })
}
