import type { PlanActivity } from './dashboard'
import { dashboardDragCss } from './dashboardDrag'

/**
 * What the dashboard's rows are made of: the progress ring, how a row answers a click and moves, its
 * popovers, and the styles. client/dashboard/ draws them for the hosted app and the local service.
 */

/** Rows the list shows before "Show more". Every plan with a question shows whatever the number. */
export const ROWS_SHOWN = 12

/** The same for each project's section. */
export const GROUP_ROWS_SHOWN = 5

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
      // A drag of the diagram, or a press beside its steps, is not one on the row.
      if (target.closest('a, button, .progress-diagram')) return
      if (target.closest('.dash-summary p') && event.detail === 1 && window.matchMedia('(pointer: fine)').matches) return toggleSoon(row, toggle)
      // The line itself cannot be selected, so a click there never ends a selection.
      if (!target.closest('.dash-row-head') && selecting(row)) return
    }
    toggle()
  }
}

/**
 * Resolves once no row or section in the list moves, and no plan is dragged. A read that answers
 * while one does is shown after it: new or reordered elements would cut the movement short.
 */
export async function rowsStill(list: Element): Promise<void> {
  for (;;) {
    const dragged = list.closest('[data-dragging]')
    if (dragged) {
      await new Promise((resolve) => dragged.addEventListener('plandragend', resolve, { once: true }))
      continue
    }
    const moving = Array.from(list.querySelectorAll('.dash-row-fold, .dash-rows > li'))
      .flatMap((item) => item.getAnimations())
      // One that holds its last frame until its rows are gone has nothing to wait for.
      .filter((animation) => animation.playState !== 'finished')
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
    main.dashboard { max-width: 1180px; margin: 0 auto; padding: 24px var(--space-xxl) var(--space-section); }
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

    /* The tabs, the search field with its options, and the views. */
    .dash-bar { display: flex; align-items: center; gap: var(--space-xs) var(--space-md); margin: 0 0 20px; }
    .dash-bar .dash-search { flex: 1 1 auto; min-width: 0; }
    .dash-search-open { display: none; }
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
    /* The status filters: an icon and its count. The name is in the tooltip. */
    .dash-tabs .dash-tab { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 56px; }
    .dash-tabs .dash-tab span { margin: 0; }
    .dash-tabs .dash-tab svg { width: 20px; height: 20px; }
    .dash-tabs .dash-tab:is([data-filter="waiting"], [data-filter="active"]):not([aria-pressed="true"]) svg { color: var(--dash-on); }
    .dash-tabs .dash-tab[data-filter="finished"]:not([aria-pressed="true"]) svg { color: var(--dash-done); }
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

    /* The list. */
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
    .dash-group[data-menu] .dash-group-toggle { padding-left: 36px; }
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

    /* The project dialogs. client/ui/sheetDialog.css draws the box. */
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
    .dash-move-list button > span:nth-child(2) { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .dash-move-list button > svg { flex: none; width: 18px; height: 18px; }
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
    .dash-projects button > span:nth-child(2) { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    .dash-projects strong { display: block; font-size: 16px; font-weight: 500; line-height: 1.4; }
    .dash-projects small { color: var(--muted); font-size: 13px; line-height: 1.4; }
    .dash-projects button > svg { display: block; flex: none; width: 18px; height: 18px; color: var(--muted); }
    /* A plan: its name and its steps on one line. A click anywhere but on the title opens the diagram, the details, and the actions under it. */
    .dash-row { border-bottom: 1px solid var(--line); cursor: pointer; -webkit-tap-highlight-color: transparent; }
    .dash-row-head {
      display: grid;
      grid-template-columns: 248px minmax(0, 1fr) 33px;
      align-items: center;
      min-height: 76px;
      color: var(--ink);
      -webkit-user-select: none;
      user-select: none;
    }
    .dash-row-name { display: grid; grid-template-columns: 22px minmax(0, 1fr); gap: 0 var(--space-sm); align-items: start; padding: 0 var(--space-md) var(--space-xs) 0; }
    .dash-row-name > .dash-ring { padding-top: 16px; }
    .dash-row-name p { grid-column: 2; display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: center; margin: 0; }
    .dash-ring svg { display: block; width: 22px; height: 22px; }
    .dash-ring-track { stroke: var(--dash-track); }
    .dash-ring-on { stroke: var(--dash-on); }
    .dash-ring-idle { stroke: var(--dash-idle); }
    .dash-ring-done { stroke: var(--dash-done); }
    .dash-ring-stopped { stroke: var(--dash-stopped); }
    .dash-ring-dot { fill: var(--dash-on); }
    /* A row grows and shrinks by a grid track from 0fr to 1fr. data-open is empty while the row is open
       and "closing" until it has shrunk, so its contents stay to the end. */
    .dash-row-fold { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 200ms var(--ease-out); }
    .dash-row[data-open=""] .dash-row-fold { grid-template-rows: 1fr; }
    .dash-row-fold { grid-template-columns: minmax(0, 1fr); }
    /* Clips only downward, so the bin's tap area may still pass the side. */
    .dash-row-clip { min-height: 0; overflow-y: clip; opacity: 0; transition: opacity 200ms var(--ease-out); }
    .dash-row[data-open=""] .dash-row-clip { opacity: 1; }
    .dash-row-title { justify-self: start; min-width: 0; max-width: 100%; border-radius: 4px; }
    /* The link is only as wide as its text, and as tall as a finger needs. A very long title is cut, and the open row has all of it. */
    .dash-row-title > * {
      display: -webkit-box;
      overflow: hidden;
      padding: 16px 0 2px;
      border-bottom: 4px solid transparent;
      color: inherit;
      font-size: 16px;
      font-weight: 500;
      line-height: 22px;
      text-decoration: none;
      outline: none;
      overflow-wrap: anywhere;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 3;
    }
    @media (hover: hover) { .dash-row-title a:hover { text-decoration: underline; text-underline-offset: 3px; } }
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
    .dash-row-body { padding-bottom: var(--space-md); }
    .dash-row-foot { display: flex; align-items: center; justify-content: space-between; gap: var(--space-md) var(--space-xl); }
    .dash-summary { min-width: 0; font-size: 14px; line-height: 1.5; font-variant-numeric: tabular-nums; }
    .dash-summary p { margin: 0; color: var(--muted); overflow-wrap: anywhere; }
    .dash-summary .dash-full-title { margin-bottom: var(--space-xxs); color: var(--ink); font-weight: 500; }
    .dash-summary .dash-place { font-family: var(--font-mono); font-size: 13px; }
    .dash-list[hidden] { display: none; }
    .dash-row-actions { display: flex; flex: none; align-items: center; gap: var(--space-xs); }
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
      /* The icon, not its tap area, ends at the list's edge. */
      margin: 0 -12px 0 var(--space-md);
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
    .dash-empty a { color: var(--accent); }
    .dash-empty p:first-child { color: var(--ink); font-size: 18px; font-weight: 600; line-height: 1.4; }

${dashboardDragCss()}
    @media (max-width: 980px) {
      .dash-bar { flex-wrap: wrap; }
      .dash-tabs { order: 3; width: 100%; }
    }
    /* On a phone the field is behind a button, on a line of its own, and a plan's steps are under its name. */
    @media (max-width: 720px) {
      main.dashboard { padding: var(--space-md) var(--space-md) 40px; }
      /* One line also on the narrowest phone: Detailed counts on the height of the title bar. */
      .titlebar .chrome-tools { flex-wrap: nowrap; gap: var(--space-xxs); }
      .titlebar .brand { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dash-bar { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 10px 0; margin-bottom: var(--space-xs); }
      .dash-bar .dash-search { display: contents; }
      .dash-bar .dash-lens { order: -1; }
      .dash-search-open { display: inline-grid; }
      .dash-search .dash-icon-btn { order: 0; }
      .dash-search:not([data-open]) .dash-search-box { display: none; }
      .dash-search-box { order: 1; grid-column: 1; }
      .dash-search-box:not(:has(+ .dash-search-actions)) { grid-column: 1 / -1; }
      .dash-search-actions { order: 1; grid-column: 2 / -1; }
      .dash-tabs { order: 3; grid-column: 1 / -1; }
      .dash-row-head { grid-template-columns: minmax(0, 1fr) 33px; padding-bottom: 10px; }
      .dash-row-head > .dash-chevron { grid-row: 1; grid-column: 2; align-self: start; margin-top: 4px; }
      .dash-row-foot { flex-direction: column; align-items: stretch; }
      .dash-delete { margin-left: auto; }
      .dash-running-word { display: none; }
    }
    @media (max-width: 480px) {
      /* The bar has no room for it beside the tools. The logo opens the same page. */
      .dash-tools ~ .titlebar-action[href="/"] { display: none; }
    }
    @media (max-width: 349px) {
      .dash-tools ~ .titlebar-action[href="/agents"] { display: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      .dash-chevron svg, .dash-group-chevron, .dash-row-fold, .dash-row-clip { transition: none; }
      .dash-icon-btn[aria-busy="true"] svg { animation-duration: 1.6s; }
    }
  `
}
