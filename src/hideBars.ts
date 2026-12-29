/**
 * On a phone, the bars leave the screen while the person scrolls down and come back as soon as they scroll up:
 * the title bar on every page, and on a plan page also Plan and Workflow and the buttons at the bottom.
 * This sets `data-bars` on the root, and the styles move the bars (src/hostToolbar.ts, src/planPage.css):
 * `hidden` moves all of them, and `end`, at the end of the page, keeps the bottom buttons in view so that
 * the person can answer there. Without the attribute every bar shows, as it always does on a computer.
 *
 * Only a scroll by touch counts. A jump, a restored position, or text that arrives above does not move the bars.
 */
export function hideBarsOnScroll(): void {
  const win = window as Window & { __livingPlanHideBars?: boolean }
  if (win.__livingPlanHideBars) return
  win.__livingPlanHideBars = true

  const bars = '.titlebar, .view-bar, .plan-toc-toggle, .plan-corner-actions, .review-dock, .plan-agent-dock'
  const root = document.documentElement
  const phone = window.matchMedia('(pointer: coarse) and (max-width: 720px), (pointer: coarse) and (max-height: 500px)')
  /** How far a scroll goes before it counts, so a resting finger moves nothing. */
  const downBy = 24
  const upBy = 12
  /** From this close to the end of the page, the bottom buttons show. */
  const endWithin = 48
  /** A flick scrolls on after the finger leaves. Its scroll events follow each other closer than this. */
  const flickGap = 200

  let turn = window.scrollY
  let height = root.scrollHeight
  let touchedAt = -Infinity

  const show = () => {
    delete root.dataset.bars
    turn = window.scrollY
  }
  /** A menu or the contents is open from a bar, or the keyboard is on one. */
  const inUse = () =>
    document.querySelector(`:is(${bars})[aria-expanded="true"], :is(${bars}) [aria-expanded="true"], :is(${bars}):focus-visible, :is(${bars}) :focus-visible`) !== null

  const onScroll = () => {
    const max = root.scrollHeight - window.innerHeight
    // iOS scrolls past both ends and springs back. That is not a change of direction.
    const y = Math.max(0, Math.min(window.scrollY, max))
    const now = performance.now()
    const byTouch = now - touchedAt < flickGap
    if (byTouch) touchedAt = now
    const grew = root.scrollHeight !== height
    height = root.scrollHeight
    if (!phone.matches || y <= downBy) return show()
    if (!byTouch || grew) {
      turn = y
      // The page got shorter under a reader who was near its end.
      if (root.dataset.bars === 'hidden' && max - y <= endWithin) root.dataset.bars = 'end'
      return
    }
    const hidden = root.dataset.bars !== undefined
    turn = hidden ? Math.max(turn, y) : Math.min(turn, y)
    if (hidden && turn - y >= upBy) return show()
    if (!hidden && (y - turn < downBy || inUse())) return
    root.dataset.bars = max - y <= endWithin ? 'end' : 'hidden'
  }

  const onTouch = () => {
    touchedAt = performance.now()
  }
  const onUse = (event: Event) => {
    if (root.dataset.bars !== undefined && event.target instanceof Element && event.target.closest(bars)) show()
  }

  window.addEventListener('scroll', onScroll, { passive: true })
  document.addEventListener('touchmove', onTouch, { passive: true, capture: true })
  document.addEventListener('focusin', onUse)
  document.addEventListener('click', onUse, true)
  phone.addEventListener('change', show)
  // The Messages sheet covers the bottom buttons. They are there when it closes, also by a drag, which is not a click.
  new MutationObserver(() => {
    if (!root.dataset.messagesPane) show()
  }).observe(root, { attributes: true, attributeFilter: ['data-messages-pane'] })
}
