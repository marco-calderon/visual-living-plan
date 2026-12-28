import type { PlanActivity } from './dashboard'
import { dashboardDragCss } from './dashboardDrag'

/**
 * What both dashboards draw the same way: the progress ring, the icons, the one-line plan rows and
 * the facts an open row shows, and the two popovers (activity numbers, filter and search options).
 * The loopback page builds them with DOM calls and the hosted page with React, from the same
 * classes and CSS. Functions here are self-contained: the local script inlines them with `toString()`.
 */

/** Rows the list shows before "Show more". Every plan with a question shows whatever the number. */
export const ROWS_SHOWN = 12

/** The same for each project's section. */
export const GROUP_ROWS_SHOWN = 5

const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`

/** The local page's icons. The hosted page draws the same Lucide ones: `chart-no-axes-column`, `workflow`, `refresh-ccw`, `list-filter`, `chevron-down`, `arrow-up-right`, `folder-input`, `check`, `chevron-right`, `ellipsis`, `folder`, `list-checks`, and `trash-2`. */
export const DASHBOARD_ICONS = {
  activity: svg('<path d="M5 21v-6"/><path d="M12 21V3"/><path d="M19 21V9"/>'),
  refresh: svg(
    '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  ),
  progress: svg('<rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect width="8" height="8" x="13" y="13" rx="2"/>'),
  options: svg('<path d="M3 6h18"/><path d="M7 12h10"/><path d="M10 18h4"/>'),
  chevron: svg('<path d="m6 9 6 6 6-6"/>'),
  open: svg('<path d="M7 7h10v10"/><path d="M7 17 17 7"/>'),
  move: svg(
    '<path d="M2 9V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-1"/><path d="M2 13h10"/><path d="m9 16 3-3-3-3"/>',
  ),
  check: svg('<path d="M20 6 9 17l-5-5"/>'),
  next: svg('<path d="m9 18 6-6-6-6"/>'),
  menu: svg('<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>'),
  folder: svg(
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  ),
  select: svg('<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>'),
  remove: svg(
    '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  ),
} as const

/**
 * A row's state as one shape. An open plan is a ring that fills with its finished phases: blue while
 * it waits on the person or an agent works on it, with a dot in the middle for the agent, and gray
 * while idle. A finished run is a check disc, a stopped one a ban. The row names the state in words
 * for screen readers and in its facts, so it never rests on color alone.
 */
export function progressRing(activity: PlanActivity, asking: number, fraction: number): string {
  const open = '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'
  if (activity === 'executed') {
    return `${open}<g class="dash-ring-done" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="m16 9.5-5 5-2.5-2.5"/></g></svg>`
  }
  if (activity === 'interrupted') {
    return `${open}<g class="dash-ring-stopped" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M5.7 5.7 18.3 18.3"/></g></svg>`
  }
  const share = Math.max(0, Math.min(1, Number(fraction) || 0))
  const tone = activity === 'active' || asking > 0 ? 'dash-ring-on' : 'dash-ring-idle'
  const around = 2 * Math.PI * 9
  const dash = share < 1 ? ` stroke-dasharray="${(share * around).toFixed(1)} ${around.toFixed(1)}" transform="rotate(-90 12 12)"` : ''
  return (
    `${open}<circle class="dash-ring-track" cx="12" cy="12" r="9" stroke-width="3"/>` +
    (share > 0 ? `<circle class="${tone}" cx="12" cy="12" r="9" stroke-width="3"${dash}/>` : '') +
    (activity === 'active' ? '<circle class="dash-ring-dot" cx="12" cy="12" r="3.5"/>' : '') +
    '</svg>'
  )
}

/**
 * An open row's phases as one bar: a part for each phase, filled when it is done, in the ring's
 * color. The phase an agent works on now is half lit. Many phases draw as one part, since theirs
 * would be too thin to see. The text under it says the same, so screen readers skip the bar.
 */
export function phaseBar(activity: PlanActivity, asking: number, done: number, total: number, phaseActive: boolean): string {
  const count = Math.max(0, Math.floor(Number(total) || 0))
  if (count === 0) return ''
  const finished = Math.max(0, Math.min(count, Math.floor(Number(done) || 0)))
  const tone =
    activity === 'executed' ? 'done' : activity === 'interrupted' ? 'stopped' : activity === 'active' || asking > 0 ? 'on' : 'idle'
  const parts =
    count > 24
      ? `<i data-part="done" style="flex-grow:${finished}"></i><i style="flex-grow:${count - finished}"></i>`
      : Array.from({ length: count }, (_, index) =>
          index < finished ? '<i data-part="done"></i>' : index === finished && activity === 'active' && phaseActive ? '<i data-part="now"></i>' : '<i></i>',
        ).join('')
  return `<span class="dash-phase-bar" data-tone="${tone}"${count > 24 ? ' data-whole' : ''} aria-hidden="true">${parts}</span>`
}

/**
 * Put an opening popover under its button, right edges level, inside the window. The title bar
 * stays put while the page scrolls, so its popover is fixed. The other moves with the page.
 */
export function placePopover(button: Element, popover: HTMLElement, fixed: boolean): void {
  const box = button.getBoundingClientRect()
  const width = document.documentElement.clientWidth
  // A closed popover has no box yet, so its width comes from the style sheet.
  const wide = Number.parseFloat(getComputedStyle(popover).getPropertyValue('--pop-width')) || 0
  const right = Math.max(16, Math.min(width - box.right, width - wide - 16))
  popover.style.position = fixed ? 'fixed' : 'absolute'
  popover.style.top = `${Math.round(box.bottom + 4 + (fixed ? 0 : window.scrollY))}px`
  popover.style.right = `${Math.round(right)}px`
  popover.style.maxHeight = fixed ? `${Math.max(160, Math.round(window.innerHeight - box.bottom - 20))}px` : ''
}

/**
 * Makes a native dialog with the class `dash-sheet` follow a finger down on a phone, and closes it
 * when the swipe is long or quick enough. A list that is scrolled down scrolls first. While
 * `mayClose` says no, for example during a request, the drawer goes back up. It also keeps the
 * drawer's contents over the software keyboard. The hosted page uses Base UI's drawer instead.
 */
export function bottomSheet(dialog: HTMLDialogElement, mayClose: () => boolean = () => true): void {
  const phone = window.matchMedia('(max-width: 720px)')
  let from: { x: number; y: number } | null = null
  let dragging = false
  let last = { y: 0, at: 0 }
  let speed = 0

  /** True when nothing between the finger and the drawer has scrolled down. */
  function atTop(target: EventTarget | null): boolean {
    for (let node = target instanceof Element ? target : null; node; node = node.parentElement) {
      if (node.scrollTop > 0) return false
      if (node === dialog) return true
    }
    return true
  }
  function rest() {
    from = null
    dragging = false
    delete dialog.dataset.dragging
    dialog.style.removeProperty('--sheet-drag')
  }
  dialog.addEventListener(
    'touchstart',
    (event) => {
      const touch = event.touches[0]
      const field = event.target instanceof Element && event.target.closest('input, textarea, select')
      if (dragging) rest()
      from = touch && phone.matches && event.touches.length === 1 && !field && atTop(event.target) ? { x: touch.clientX, y: touch.clientY } : null
    },
    { passive: true },
  )
  dialog.addEventListener(
    'touchmove',
    (event) => {
      const touch = event.touches[0]
      if (!from || !touch) return
      const down = touch.clientY - from.y
      if (!dragging) {
        // Up or sideways first is a scroll.
        if (down < -4 || Math.abs(touch.clientX - from.x) > 10) from = null
        if (!from || down < 6) return
        dragging = true
        dialog.dataset.dragging = ''
        last = { y: touch.clientY, at: event.timeStamp }
        speed = 0
      }
      if (event.cancelable) event.preventDefault()
      const passed = event.timeStamp - last.at
      if (passed > 0) speed = (touch.clientY - last.y) / passed
      last = { y: touch.clientY, at: event.timeStamp }
      dialog.style.setProperty('--sheet-drag', `${Math.max(0, down)}px`)
    },
    { passive: false },
  )
  dialog.addEventListener('touchend', (event) => {
    const far = dragging && from ? last.y - from.y : 0
    const quick = speed > 0.5 && event.timeStamp - last.at < 100
    const close = dragging && (quick || far > dialog.offsetHeight / 3) && mayClose()
    rest()
    if (close) dialog.close()
  })
  dialog.addEventListener('touchcancel', rest)

  const view = window.visualViewport
  function overKeyboard() {
    const covered = view && dialog.open && phone.matches ? Math.max(0, window.innerHeight - view.height - view.offsetTop) : 0
    // A pinch zoom also makes the visible part smaller. That is not a keyboard.
    dialog.style.setProperty('--sheet-keyboard', `${view && view.scale === 1 ? Math.round(covered) : 0}px`)
  }
  view?.addEventListener('resize', overKeyboard)
  dialog.addEventListener('close', overKeyboard)
}

/**
 * A press outside an open popover or menu closes it. When that press lands on a row it must not
 * open the plan, or expand or collapse the row, as well: its click is marked `defaultPrevented`,
 * which `rowClicks` reads. Delete and a menu's own button still act. Returns a function that
 * removes the listeners.
 */
export function keepDismissOffRows(): () => void {
  let dismissing = false
  function onPress() {
    dismissing = document.querySelector(':popover-open, [aria-haspopup][aria-expanded="true"]') !== null
  }
  function onClick(event: MouseEvent) {
    // A click from the keyboard has no press before it, and a detail of 0.
    if (!dismissing || event.detail === 0) return
    dismissing = false
    if (!(event.target instanceof Element) || !event.target.closest('.dash-row, .dash-group')) return
    if (!event.target.closest('.dash-delete, [aria-haspopup]')) event.preventDefault()
  }
  document.addEventListener('pointerdown', onPress, true)
  document.addEventListener('click', onClick, true)
  return () => {
    document.removeEventListener('pointerdown', onPress, true)
    document.removeEventListener('click', onClick, true)
  }
}

/**
 * Expands or collapses a row on a click anywhere but its links and action buttons. The chevron is
 * one of those places, so the keyboard comes through here too. Selecting text in the expanded area
 * leaves the row open. With a mouse, a click on that text waits a moment, since it may be the first
 * half of a double-click or come just before a drag. When a slower second press arrives after the
 * row began to close, the row opens again, and that press does nothing to what slid under it.
 */
export function rowClicks(): (event: MouseEvent, row: Element, toggle: () => void) => void {
  const wait = 300
  /** Ends the watch for a second press, and with it a click still waiting. */
  let forget = () => {}

  function selecting(row: Element): boolean {
    const body = row.querySelector('.dash-row-body')
    const selection = window.getSelection()
    return Boolean(body && selection && !selection.isCollapsed && selection.containsNode(body, true))
  }

  function toggleSoon(row: Element, toggle: () => void) {
    let closed = false
    function act() {
      // A click on selected text clears the selection only after the click, so look now.
      if (selecting(row)) return forget()
      closed = true
      toggle()
    }
    let timer = setTimeout(act, wait)
    const over = setTimeout(() => forget(), wait * 3)
    function onPress(event: MouseEvent) {
      if (closed && event.detail > 1) {
        event.preventDefault()
        const drop = (click: Event) => {
          click.preventDefault()
          click.stopPropagation()
        }
        document.addEventListener('click', drop, true)
        // The click follows the release at once. A drag may bring none.
        document.addEventListener('mouseup', () => setTimeout(() => document.removeEventListener('click', drop, true)), { capture: true, once: true })
        toggle()
        forget()
      } else if (closed || event.detail > 1 || selecting(row) || (event.target instanceof Element && event.target.closest('.dash-summary'))) {
        forget()
      } else {
        // Nothing may move under a held button, or its click would miss. A click on a row ends this wait.
        clearTimeout(timer)
        clearTimeout(over)
        document.addEventListener('mouseup', onRelease, true)
      }
    }
    function onRelease() {
      forget()
      timer = setTimeout(act, 50)
      forget = () => {
        clearTimeout(timer)
        forget = () => {}
      }
    }
    document.addEventListener('mousedown', onPress, true)
    forget = () => {
      clearTimeout(timer)
      clearTimeout(over)
      document.removeEventListener('mousedown', onPress, true)
      document.removeEventListener('mouseup', onRelease, true)
      forget = () => {}
    }
  }

  return (event, row, toggle) => {
    const target = event.target
    // React also sends clicks from a row's menus and dialogs, which are elsewhere in the page.
    if (event.defaultPrevented || !(target instanceof Element) || !row.contains(target)) return
    forget()
    if (!target.closest('.dash-chevron')) {
      if (target.closest('a, button')) return
      if (target.closest('.dash-summary p') && event.detail === 1 && window.matchMedia('(pointer: fine)').matches) return toggleSoon(row, toggle)
      // The line itself cannot be selected, so a click there never ends a selection.
      if (!target.closest('.dash-row-head') && selecting(row)) return
    }
    toggle()
  }
}

/**
 * Resolves once no row in the list grows or shrinks, and no plan is dragged. A read that answers
 * while one does is shown after it: new or reordered elements would cut the movement short.
 */
export async function rowsStill(list: Element): Promise<void> {
  for (;;) {
    const dragged = list.closest('[data-dragging]')
    if (dragged) {
      await new Promise((resolve) => dragged.addEventListener('plandragend', resolve, { once: true }))
      continue
    }
    const moving = Array.from(list.querySelectorAll('.dash-row-fold')).flatMap((fold) => fold.getAnimations())
    if (moving.length === 0) return
    await Promise.allSettled(moving.map((animation) => animation.finished))
  }
}

/**
 * The status colors are the design system's status tokens, stepped for the dark theme so each
 * keeps 3:1 against the canvas. The question pill is the change-tag blue pair (4.5:1 text).
 */
export function dashboardRowsCss(): string {
  return `
    :root {
      --dash-on: #0094fc;
      --dash-idle: #71717a;
      --dash-done: #0a7a38;
      --dash-stopped: #8a5300;
      --dash-ask-bg: #dbeafe;
      --dash-ask-fg: #1e40af;
      --dash-delete: #c9322a;
      --dash-track: color-mix(in srgb, var(--ink) 15%, transparent);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --dash-idle: #949494;
        --dash-done: #4ade80;
        --dash-stopped: #f5c451;
        --dash-ask-bg: #12294a;
        --dash-ask-fg: #a8cdff;
        --dash-delete: #ff8a7a;
      }
    }
    main.dashboard { max-width: 1120px; margin: 0 auto; padding: 28px var(--space-xxl) var(--space-section); }
    .dash-sr {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }

    /* Round icon buttons in the title bar and beside the search field. */
    .dash-icon-btn {
      position: relative;
      display: inline-grid;
      place-items: center;
      flex: none;
      width: 44px;
      height: 44px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--ink);
      cursor: pointer;
      transition: background-color 150ms ease;
    }
    .dash-icon-btn svg { display: block; width: 20px; height: 20px; }
    .dash-icon-btn:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
    .dash-icon-btn:disabled { cursor: progress; }
    .dash-icon-btn[aria-busy="true"] svg { animation: dash-spin 0.8s linear infinite; }
    .dash-icon-btn[data-on]::after {
      content: "";
      position: absolute;
      top: 9px;
      right: 9px;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--dash-on);
    }
    .dash-tools { display: inline-flex; }

    /* Tabs on the left, search and its options on the right. */
    .dash-bar { display: flex; align-items: center; gap: var(--space-xs) var(--space-xl); margin: 0 0 20px; }
    .dash-bar .dash-search { flex: 1 1 auto; min-width: 0; }
    .dash-tabs { display: flex; gap: 2px; flex: none; max-width: 100%; overflow-x: auto; scrollbar-width: none; }
    .dash-tabs::-webkit-scrollbar { display: none; }
    .dash-tab {
      flex: none;
      height: 44px;
      padding: 0 var(--space-sm);
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--ink);
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      line-height: 1.4;
      white-space: nowrap;
      cursor: pointer;
      transition: background-color 150ms ease, color 150ms ease;
    }
    .dash-tab span { margin-left: 2px; font-weight: 500; opacity: 0.8; font-variant-numeric: tabular-nums; }
    .dash-tab[aria-pressed="true"] { background: var(--primary); color: var(--on-primary); }
    .dash-tab:focus-visible,
    .dash-icon-btn:focus-visible,
    .dash-delete:focus-visible,
    .dash-row-title:has(a:focus-visible),
    .dash-chevron:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    /* Scrolling tabs clip an outline outside the pill. */
    .dash-tab:focus-visible { outline-offset: -2px; }
    .dash-tab[aria-pressed="true"]:focus-visible { box-shadow: inset 0 0 0 4px var(--canvas); }

    /* Popovers: the browser closes them on Escape or a press outside, and returns focus. */
    .dash-pop {
      --pop-width: 320px;
      inset: auto;
      box-sizing: border-box;
      width: min(var(--pop-width), calc(100vw - 32px));
      margin: 0;
      padding: var(--space-md);
      overflow-y: auto;
      border: 1px solid var(--line);
      border-radius: 12px;
      background: var(--canvas);
      color: var(--ink);
      box-shadow: var(--shadow-popover);
    }
    .dash-pop-options { --pop-width: 264px; padding: var(--space-xs); }
    .dash-pop fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
    .dash-pop fieldset + fieldset { margin-top: var(--space-xxs); padding-top: var(--space-xxs); border-top: 1px solid var(--line); }
    .dash-pop legend {
      float: left;
      width: 100%;
      padding: var(--space-xs) 10px 0;
      color: var(--muted);
      font-size: 12px;
      font-weight: 600;
      line-height: 1.4;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    .dash-option {
      clear: both;
      display: flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      padding: 0 10px;
      border-radius: 8px;
      font-size: 15px;
      cursor: pointer;
    }
    .dash-option:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
    .dash-option input { width: 18px; height: 18px; flex: none; margin: 0; accent-color: var(--accent); }
    .dash-option input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .dash-pop .tabs {
      display: inline-flex;
      gap: 2px;
      max-width: 100%;
      padding: 3px;
      border: 1px solid var(--line);
      border-radius: 999px;
    }
    .dash-pop .dash-tab { height: 38px; }
    .dash-pop .status { margin: var(--space-sm) 0 0; color: var(--muted); font-size: 14px; line-height: 1.5; }
    .dash-pop .dash-facts { margin-top: var(--space-sm); font-size: 15px; }
    .dash-pop .dash-facts dd { font-weight: 600; }
    .dash-footnote { margin: var(--space-md) 0 0; color: var(--muted); font-size: 13px; line-height: 1.5; }

    /* Label and value rows: the activity numbers. */
    .dash-facts { display: grid; gap: var(--space-xs); margin: 0; font-size: 14px; line-height: 1.4; }
    .dash-facts > div { display: flex; justify-content: space-between; gap: var(--space-md); min-width: 0; }
    .dash-facts dt { flex: none; color: var(--muted); }
    .dash-facts dd { min-width: 0; margin: 0; color: var(--ink); text-align: right; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }

    .dash-notice { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-xs); margin: 0 0 var(--space-sm); color: var(--muted); font-size: 14px; line-height: 1.5; }

    /* The list. One line per plan. The title opens the plan. A click anywhere else on the row, or its chevron, opens the row's facts and actions under it. */
    .dash-list-head,
    .dash-row-head {
      display: grid;
      grid-template-columns: 22px minmax(0, 1fr) 120px 118px 84px 33px;
      gap: 0 14px;
      align-items: center;
    }
    .dash-list-head {
      min-height: 36px;
      border-bottom: 1px solid var(--line);
      color: var(--muted);
      font-size: 13px;
      font-weight: 600;
    }
    .dash-rows { margin: 0; padding: 0; list-style: none; }
    /* A project's section: its head and its rows are items of the same list. The whole head collapses it. */
    .dash-group { border-bottom: 1px solid var(--line); }
    :is(.dash-row, .dash-group, .dash-group-more, .dash-group-empty) + .dash-group { padding-top: 20px; }
    .dash-group h2 { margin: 0; font: inherit; }
    .dash-group-toggle {
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      width: 100%;
      min-height: 45px;
      padding: 0;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: var(--ink);
      font: inherit;
      font-size: 16px;
      font-weight: 700;
      line-height: 23px;
      text-align: left;
      cursor: pointer;
      -webkit-tap-highlight-color: transparent;
    }
    .dash-group-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .dash-group-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .dash-group-count { flex: none; color: var(--muted); font-size: 14px; font-weight: 400; font-variant-numeric: tabular-nums; }
    .dash-group-toggle .dash-ask { flex: none; margin-left: auto; }
    .dash-group-chevron { display: block; flex: none; width: 18px; height: 18px; margin-left: auto; transition: transform 200ms var(--ease-out); }
    .dash-ask + .dash-group-chevron { margin-left: 7px; }
    .dash-group-chevron svg { display: block; width: 18px; height: 18px; }
    .dash-group-toggle[aria-expanded="true"] .dash-group-chevron { transform: rotate(180deg); }
    /* The project's menu lies over the line, left of the chevron, which leaves it room. */
    .dash-group { position: relative; }
    .dash-group[data-menu] .dash-group-count { margin-right: 38px; }
    .dash-group[data-menu] .dash-ask { margin-right: 38px; }
    .dash-group[data-menu] .dash-ask + .dash-group-chevron { margin-left: 0; }
    .dash-group-menu {
      position: absolute;
      right: 18px;
      bottom: 0;
      display: grid;
      place-items: center;
      width: 44px;
      height: 45px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
    }
    .dash-group-menu:hover, .dash-group-menu[aria-expanded="true"] { color: var(--ink); }
    .dash-group-menu:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .dash-group-menu svg { display: block; width: 20px; height: 20px; }
    .dash-pop-menu { --pop-width: 200px; padding: var(--space-xxs); }
    .dash-menu-item {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      min-height: 44px;
      padding: 0 10px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--ink);
      font: inherit;
      font-size: 15px;
      text-align: left;
      cursor: pointer;
    }
    .dash-menu-item:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
    .dash-menu-item:disabled { color: var(--muted); cursor: not-allowed; }
    .dash-menu-item:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .dash-menu-item svg { display: block; flex: none; width: 18px; height: 18px; }
    .plan-menu-popup.dash-project-menu .plan-menu-item { min-height: 44px; font-size: 15px; font-weight: 400; }
    .dash-group-more .plan-btn { width: 100%; height: 44px; margin-top: var(--space-xs); }
    /* The list's own first line is the first section's, not a second hairline over it. */
    .dash-rows[data-grouped] { border-top: 0; }

    /* The project dialogs. The hosted page draws the box itself (client/ui/sheetDialog.css). */
    dialog.dash-move {
      box-sizing: border-box;
      width: min(24rem, calc(100vw - 32px));
      max-height: calc(100dvh - 32px);
      margin: auto;
      padding: var(--space-xl);
      overflow-y: auto;
      border: 1px solid var(--line);
      border-radius: 16px;
      background: var(--canvas);
      color: var(--ink);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.18);
    }
    dialog.dash-move::backdrop { background: rgba(0, 0, 0, 0.45); }
    /* On a phone a native dialog with this class is a drawer at the bottom of the screen. bottomSheet() adds the swipe that closes it. */
    @media (max-width: 720px) {
      dialog.dash-sheet {
        width: 100%;
        max-width: none;
        max-height: calc(100dvh - 48px);
        margin: auto 0 0;
        padding: 0 20px calc(20px + env(safe-area-inset-bottom, 0px) + var(--sheet-keyboard, 0px));
        border-width: 1px 0 0;
        border-radius: 16px 16px 0 0;
        overscroll-behavior: contain;
        transform: translateY(100%);
        transition: transform 300ms cubic-bezier(0.32, 0.72, 0, 1), overlay 300ms allow-discrete, display 300ms allow-discrete;
      }
      dialog.dash-sheet[open] { transform: translateY(var(--sheet-drag, 0px)); }
      dialog.dash-sheet[data-dragging] { transition: none; }
      @starting-style { dialog.dash-sheet[open] { transform: translateY(100%); } }
      dialog.dash-sheet::before {
        content: "";
        display: block;
        width: 36px;
        height: 4px;
        margin: 10px auto 14px;
        border-radius: 999px;
        background: color-mix(in srgb, var(--ink) 25%, transparent);
      }
      /* This one is a grid, whose gap is already under the handle. */
      dialog.plan-alert-content.dash-sheet::before { margin-bottom: -2px; }
    }
    .dash-move h2 { margin: 0; font-size: 18px; font-weight: 600; line-height: 1.4; }
    .dash-move-plan { margin: 4px 0 var(--space-sm); color: var(--muted); font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
    .dash-move-list { max-height: 264px; margin: 0 -10px; padding: 2px; overflow-y: auto; }
    .dash-move-list button {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: var(--space-xs);
      width: 100%;
      min-height: 44px;
      padding: 8px 10px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--ink);
      font: inherit;
      font-size: 15px;
      text-align: left;
      overflow-wrap: anywhere;
      cursor: pointer;
    }
    .dash-move-list button:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
    .dash-move-list button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .dash-move-list button svg { flex: none; width: 18px; height: 18px; }
    .dash-move form { margin: var(--space-sm) 0 0; padding-top: var(--space-md); border-top: 1px solid var(--line); }
    .dash-move label { display: block; margin-bottom: var(--space-xs); font-size: 14px; font-weight: 500; }
    /* Under 16px, iOS zooms the page when the field takes focus. */
    .dash-move input { box-sizing: border-box; width: 100%; height: 44px; padding: 0 12px; border: 1px solid var(--hairline-strong); border-radius: 8px; background: var(--canvas); color: var(--ink); font: inherit; font-size: 16px; }
    .dash-move input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    .dash-move-error { margin: var(--space-sm) 0 0; color: var(--dash-delete); font-size: 14px; }
    .dash-move-actions { display: flex; justify-content: flex-end; gap: var(--space-xs); margin-top: var(--space-md); }
    .dash-move-actions .plan-btn { height: 44px; }
    .dash-move h2:focus { outline: none; }
    .dash-move h2 { overflow-wrap: anywhere; }
    .dash-move form.dash-edit-project { margin: 0; padding: 0; border: 0; }
    .dash-edit-project h2 + label { margin-top: var(--space-md); }
    .dash-move-note { margin: var(--space-sm) 0 0; color: var(--muted); font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
    .plan-btn.dash-remove { color: var(--dash-delete); }
    .dash-remove-link { height: 44px; margin-right: auto; padding: 0; border: 0; border-radius: 4px; background: none; color: var(--dash-delete); font: inherit; font-size: 15px; font-weight: 600; cursor: pointer; }
    .dash-remove-link:disabled { opacity: 0.5; cursor: not-allowed; }
    .dash-remove-link:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .dash-projects { max-height: min(420px, 50dvh); margin: var(--space-xs) -2px 0; padding: 0 2px; overflow-y: auto; }
    .dash-projects button {
      display: flex;
      align-items: center;
      gap: var(--space-sm);
      width: 100%;
      min-height: 60px;
      padding: 8px 0;
      border: 0;
      border-bottom: 1px solid var(--line);
      background: transparent;
      color: var(--ink);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }
    .dash-projects button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
    .dash-projects button > span:first-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .dash-projects strong { display: block; font-size: 16px; font-weight: 500; line-height: 1.4; }
    .dash-projects small { color: var(--muted); font-size: 13px; line-height: 1.4; }
    .dash-projects svg { display: block; flex: none; width: 18px; height: 18px; color: var(--muted); }
    .dash-row { border-bottom: 1px solid var(--line); cursor: pointer; -webkit-tap-highlight-color: transparent; }
    .dash-row-head {
      box-sizing: border-box;
      align-items: start;
      min-height: 52px;
      padding: 3px 0;
      color: var(--ink);
      -webkit-user-select: none;
      user-select: none;
    }
    /* Everything on the line is as tall as the title's first line, so it stays level with that line
       when a long title wraps. */
    .dash-row-head > .dash-ring,
    .dash-row-head > .dash-row-ask { display: flex; align-items: center; height: 45px; }
    .dash-ring svg { display: block; width: 22px; height: 22px; }
    .dash-ring-track { stroke: var(--dash-track); }
    .dash-ring-on { stroke: var(--dash-on); }
    .dash-ring-idle { stroke: var(--dash-idle); }
    .dash-ring-done { stroke: var(--dash-done); }
    .dash-ring-stopped { stroke: var(--dash-stopped); }
    .dash-ring-dot { fill: var(--dash-on); }
    /* A row grows and shrinks in two places, both a grid track from 0fr to 1fr: the title's lines
       after its first, and the expanded area. data-open is empty while the row is open and "closing"
       until it has shrunk, so the open layout and its contents stay to the end. */
    .dash-row-name,
    .dash-row-fold { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 200ms var(--ease-out); }
    .dash-row[data-open=""] :is(.dash-row-name, .dash-row-fold) { grid-template-rows: 1fr; }
    .dash-row-fold { grid-template-columns: minmax(0, 1fr); }
    /* Clips only downward, so the bin's tap area may still pass the side. */
    .dash-row-clip { min-height: 0; overflow-y: clip; opacity: 0; transition: opacity 200ms var(--ease-out); }
    .dash-row[data-open=""] .dash-row-clip { opacity: 1; }
    /* The first line is padding here and a negative margin on the title, so the track holds only the other lines. */
    .dash-row-name { --title-line: 23px; min-width: 0; grid-template-columns: minmax(0, 1fr); padding: calc(11px + var(--title-line)) 0 11px; }
    .dash-row-title {
      justify-self: start;
      max-width: 100%;
      min-height: 0;
      margin-top: calc(-1 * var(--title-line));
      overflow-x: clip;
      border-radius: 4px;
      color: inherit;
      font-size: 16px;
      font-weight: 500;
      line-height: var(--title-line);
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    /* The link is only as wide as its text. On a closed row it is as tall as the line, whatever the font. */
    .dash-row-title a { color: inherit; text-decoration: none; outline: none; }
    .dash-row:not([data-open]) .dash-row-title a { display: block; margin: -11px 0; padding: 11px 0; overflow-x: clip; text-overflow: ellipsis; }
    .dash-row-title a:hover { text-decoration: underline; text-underline-offset: 3px; }
    .dash-row[data-asking] .dash-row-title { font-weight: 600; }
    .dash-row[data-open] .dash-row-title { overflow-y: clip; white-space: normal; overflow-wrap: anywhere; }
    .dash-ask {
      display: inline-flex;
      align-items: center;
      height: 24px;
      padding: 0 10px;
      border-radius: 999px;
      background: var(--dash-ask-bg);
      color: var(--dash-ask-fg);
      font-size: 13px;
      font-weight: 600;
      white-space: nowrap;
    }
    .dash-row-phases,
    .dash-row-when { color: var(--muted); font-size: 14px; line-height: 45px; white-space: nowrap; font-variant-numeric: tabular-nums; }
    /* The tap area reaches 15px past the list's edge, so the icon itself lines up with that edge. */
    .dash-chevron {
      display: grid;
      place-items: center;
      width: 48px;
      height: 45px;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: inherit;
      cursor: pointer;
      transition: background-color 150ms ease;
      -webkit-tap-highlight-color: transparent;
    }
    .dash-chevron:hover { background: color-mix(in srgb, var(--ink) 6%, transparent); }
    .dash-chevron svg { display: block; width: 18px; height: 18px; transition: transform 200ms var(--ease-out); }
    .dash-chevron[aria-expanded="true"] svg { transform: rotate(180deg); }
    .dash-row-body { display: grid; grid-template-columns: minmax(0, 560px); gap: var(--space-md); padding: 4px 0 20px 36px; }
    .dash-summary { display: grid; gap: var(--space-xs); font-size: 14px; line-height: 1.5; font-variant-numeric: tabular-nums; }
    .dash-summary p { margin: 0; color: var(--muted); overflow-wrap: anywhere; }
    .dash-summary .dash-counts { display: flex; justify-content: space-between; gap: var(--space-md); }
    .dash-counts > span:first-child { color: var(--ink); }
    .dash-quiet { margin-top: var(--space-xxs); }
    .dash-summary .dash-place { font-family: var(--font-mono); font-size: 13px; }
    .dash-phase-bar { display: flex; gap: 4px; }
    .dash-phase-bar[data-whole] { gap: 0; overflow: hidden; border-radius: 3px; }
    .dash-phase-bar i { flex: 1 1 0; min-width: 0; height: 6px; border-radius: 3px; background: var(--dash-track); }
    .dash-phase-bar[data-whole] i { border-radius: 0; }
    .dash-phase-bar { --bar-tone: var(--dash-on); }
    .dash-phase-bar[data-tone="idle"] { --bar-tone: var(--dash-idle); }
    .dash-phase-bar[data-tone="done"] { --bar-tone: var(--dash-done); }
    .dash-phase-bar[data-tone="stopped"] { --bar-tone: var(--dash-stopped); }
    .dash-phase-bar i[data-part="done"] { background: var(--bar-tone); }
    .dash-phase-bar i[data-part="now"] { background: color-mix(in srgb, var(--bar-tone) 50%, transparent); }
    .dash-list[hidden] { display: none; }
    .dash-row-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--space-xs); }
    /* Icons only: each button's name is its label for screen readers and its tooltip. */
    .dash-row-actions .plan-btn { width: 44px; height: 44px; padding: 0; }
    .dash-row-actions .plan-btn svg, .dash-delete svg { display: block; width: 20px; height: 20px; }
    .dash-row-actions .plan-btn.plan-action-menu { width: auto; padding: 0 12px; border-color: var(--hairline-strong); }
    .dash-row-actions .plan-action-menu svg + svg { width: 16px; height: 16px; }
    .dash-delete {
      display: inline-grid;
      place-items: center;
      width: 44px;
      height: 44px;
      /* The icon, not its tap area, ends at the phase bar's edge. */
      margin: 0 -12px 0 auto;
      padding: 0;
      border: 0;
      border-radius: 999px;
      background: transparent;
      color: var(--dash-delete);
      cursor: pointer;
      transition: background-color 150ms ease;
    }
    .dash-delete:hover:not(:disabled) { background: color-mix(in srgb, var(--dash-delete) 12%, transparent); }
    .dash-delete:disabled { opacity: 0.6; cursor: not-allowed; }
    .plan-btn.dash-more { width: 100%; height: 44px; margin-top: var(--space-xs); }
    .dash-empty { display: grid; justify-items: center; gap: var(--space-xs); padding: 72px var(--space-xl); text-align: center; }
    .dash-empty p { max-width: 34ch; margin: 0; color: var(--muted); font-size: 15px; line-height: 1.5; }
    .dash-empty p:first-child { color: var(--ink); font-size: 18px; font-weight: 600; line-height: 1.4; }

${dashboardDragCss()}
    @media (max-width: 860px) {
      .dash-bar { flex-direction: column; align-items: stretch; }
      .dash-tabs { order: 2; }
    }
    /* A phone keeps the ring, the title, and either the question or the time. The rest is in the open row. */
    @media (max-width: 720px) {
      main.dashboard { padding: var(--space-md) var(--space-md) 40px; }
      .titlebar .chrome-tools { gap: var(--space-xxs); }
      .dash-bar { gap: var(--space-xs); margin-bottom: var(--space-sm); }
      .dash-list-head { display: none; }
      .dash-rows:not([data-grouped]) { border-top: 1px solid var(--line); }
      .dash-row-head { grid-template-columns: 22px minmax(0, 1fr) auto 33px; gap: 0 12px; }
      /* The open row counts its questions itself, so the title takes the pill's place. */
      .dash-row[data-open][data-asking] .dash-row-head { grid-template-columns: 22px minmax(0, 1fr) 33px; }
      .dash-row-head > .dash-row-phases,
      .dash-row-when .dash-wide,
      .dash-row[data-asking] .dash-row-head > .dash-row-when,
      .dash-row[data-open] .dash-row-head > .dash-row-ask,
      .dash-row:not([data-asking]) .dash-row-head > .dash-row-ask { display: none; }
      .dash-row-body { padding-left: 34px; }
      .dash-running-word { display: none; }
    }
    @media (max-width: 480px) {
      /* The bar has no room for it beside the three tools. The logo opens the same page. */
      .dash-tools + .titlebar-action[href="/"] { display: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      dialog.dash-sheet, .dash-chevron svg, .dash-group-chevron, .dash-row-name, .dash-row-fold, .dash-row-clip { transition: none; }
      .dash-icon-btn[aria-busy="true"] svg { animation-duration: 1.6s; }
    }
  `
}
