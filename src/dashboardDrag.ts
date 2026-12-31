import { besideList, easeOut, reducedMotion } from './dashboardMotion'

/** Drag a plan row to another project. It draws with DOM calls only, over whatever draws the rows. */

export type PlanDragOptions = {
  enabled: () => boolean
  /** The plans that move with the row under the pointer: the selected ones, or only that one. */
  plansWith: (id: string) => string[]
  /** The key of the project all of them are in, empty for "No project". Null when they are in several. */
  home: (ids: string[]) => string | null
  /** A press on a row, which can become a drag. New rows wait from here on. */
  onPress?: () => void
  /** A drag begins. Rows that still move must be at their places when this returns. */
  onLift?: () => void
  /** Dropped on the section of a project, or of "No project" (empty). It draws the plans there before it returns, so they can glide to it. */
  onDrop: (ids: string[], project: string) => void
}

/**
 * A mouse drags at once. A finger must hold the row for a moment first, so a swipe still scrolls.
 * The row itself follows the pointer up and down, and the section at that height takes the plan.
 * The page scrolls when the plan is held near the top or the bottom. Escape, a second finger, or a
 * drop anywhere else puts it back. The keyboard and screen readers have "Move to project". `area`
 * holds the list and stays while its rows change. Returns a function that removes the listeners.
 */
export function dragPlans(area: HTMLElement, options: PlanDragOptions): () => void {
  const HOLD_MS = 350
  const LAND_MS = 250
  let press: { id: string; row: HTMLElement; x: number; y: number; touch: boolean; pointer: number; timer: number } | null = null
  let drag: {
    ids: string[]
    home: string | null
    ghost: HTMLElement
    frame: HTMLElement
    /** The middle of the row, where the sections are looked up: only the height of the pointer counts. */
    middle: number
    /** From the top of the row to the pointer. */
    grip: number
    /** False until the pointer has moved. A hold alone drops nothing. */
    moved: boolean
    target: string | undefined
    y: number
    at: number
    loop: number
  } | null = null
  /** Set by a drop: draws the plans in their new section. stop() then leaves the lifted row for it. */
  let drop: (() => void) | null = null
  /** Ends the glide of the last drop early. */
  let settle: (() => void) | null = null
  /** The finger that is still down has held a row, so its release is no tap. */
  let held = false

  function listen(on: boolean) {
    const change = on ? 'addEventListener' : 'removeEventListener'
    document[change]('pointermove', onMove as EventListener)
    document[change]('pointerup', onUp as EventListener)
    document[change]('pointercancel', stop)
    document[change]('keydown', onKey as EventListener, true)
    window[change]('blur', stop)
  }

  function onDown(event: PointerEvent) {
    // A second finger ends a drag. It is a pinch, or a mistake.
    if (press) return stop()
    held = false
    if (!options.enabled() || event.button !== 0 || !event.isPrimary || event.metaKey || event.ctrlKey || event.shiftKey) return
    if (!(event.target instanceof Element) || !event.target.closest('.dash-row-head') || event.target.closest('button, input')) return
    // The flat list has no sections to drop on.
    const row = event.target.closest<HTMLElement>('.dash-rows[data-grouped] > .dash-row')
    const id = row?.dataset.plan
    if (!row || !id) return
    const touch = event.pointerType !== 'mouse'
    press = { id, row, x: event.clientX, y: event.clientY, touch, pointer: event.pointerId, timer: touch ? window.setTimeout(lift, HOLD_MS) : 0 }
    // New rows wait from here on: a finger loses a row that is replaced under it.
    area.dataset.dragging = ''
    listen(true)
    options.onPress?.()
  }

  function lift() {
    if (!press) return
    window.clearTimeout(press.timer)
    settle?.()
    options.onLift?.()
    const { row, y } = press
    const ids = options.plansWith(press.id)
    const box = row.getBoundingClientRect()
    const ghost = document.createElement('ul')
    ghost.className = 'dash-rows dash-ghost'
    ghost.dataset.grouped = ''
    ghost.setAttribute('aria-hidden', 'true')
    ghost.style.left = `${box.left}px`
    ghost.style.width = `${box.width}px`
    // The row as it is, closed. It must not answer to the plan's id.
    const copy = row.cloneNode(true) as HTMLElement
    for (const name of ['data-plan', 'data-open', 'data-selected']) copy.removeAttribute(name)
    copy.querySelector('.dash-row-fold')?.remove()
    ghost.append(copy)
    if (ids.length > 1) {
      const count = document.createElement('span')
      count.className = 'dash-ghost-count'
      count.textContent = String(ids.length)
      ghost.append(count)
    }
    const frame = document.createElement('div')
    frame.className = 'dash-drop'
    frame.hidden = true
    document.body.append(frame, ghost)
    drag = { ids, home: options.home(ids), ghost, frame, middle: box.left + box.width / 2, grip: Math.max(0, Math.min(y - box.top, 48)), moved: false, target: undefined, y, at: performance.now(), loop: 0 }
    document.documentElement.dataset.planDrag = ''
    for (const row of area.querySelectorAll<HTMLElement>('.dash-row')) if (ids.includes(row.dataset.plan || '')) row.dataset.dragged = ''
    window.getSelection()?.removeAllRanges()
    if (press.touch) {
      held = true
      navigator.vibrate?.(10)
    }
    follow()
    drag.loop = requestAnimationFrame(tick)
  }

  function onMove(event: PointerEvent) {
    if (!press || event.pointerId !== press.pointer) return
    // The page did not hear the release, for example under a context menu.
    if (event.buttons === 0) return stop()
    const far = Math.hypot(event.clientX - press.x, event.clientY - press.y)
    if (!drag) {
      if (press.touch) {
        // The finger moves before the hold is over: a scroll.
        if (far > 8) stop()
        return
      }
      if (far < 6) return
      lift()
    }
    if (!drag) return
    drag.y = event.clientY
    if (Math.abs(event.clientY - press.y) > 8) drag.moved = true
    follow()
  }

  /** The head of the section an item of the list is in. */
  function headOf(item: Element | null): HTMLElement | null {
    let node = item
    while (node && !node.matches('.dash-group')) node = node.previousElementSibling
    return node as HTMLElement | null
  }

  /** Puts the row at the height of the pointer and marks the section there. */
  function follow() {
    if (!drag || !press) return
    const { ghost, frame, middle, grip, y } = drag
    ghost.style.transform = `translateY(${Math.round(y - grip)}px)`
    drag.target = undefined
    const under = drag.moved ? document.elementFromPoint(middle, y) : null
    const item = under && area.contains(under) ? under.closest('.dash-rows > li') : null
    // Not before the pointer has left the row: a slip on one of several selected plans must not gather them.
    const head = item === press.row ? null : headOf(item)
    if (!head || head.dataset.project === undefined || head.dataset.project === drag.home) {
      frame.hidden = true
      return
    }
    drag.target = head.dataset.project && (head.querySelector('.dash-group-name')?.textContent || head.dataset.project)
    let last: Element = head
    while (last.nextElementSibling && !last.nextElementSibling.matches('.dash-group')) last = last.nextElementSibling
    const from = (head.querySelector('h2') ?? head).getBoundingClientRect()
    frame.hidden = false
    frame.style.left = `${from.left - 8}px`
    frame.style.top = `${from.top}px`
    frame.style.width = `${from.width + 16}px`
    frame.style.height = `${last.getBoundingClientRect().bottom - from.top}px`
  }

  /** Scrolls the page while the plan is held near the top or the bottom. */
  function tick(now: number) {
    if (!drag || !press) return
    const step = (Math.min(50, now - drag.at) / 1000) * 900
    drag.at = now
    // Not before the plan has moved: a hold near an edge must stay where it is.
    if (drag.moved) {
      const edge = 72
      const top = Math.max(0, document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 0)
      const bottom = document.querySelector('.dash-selection:not([hidden])')?.getBoundingClientRect().top ?? window.innerHeight
      const { y } = drag
      const by = y < top + edge ? -Math.min(1, (top + edge - y) / edge) : y > bottom - edge ? Math.min(1, (y - bottom + edge) / edge) : 0
      if (by !== 0) window.scrollBy({ top: by * step, behavior: 'instant' })
      follow()
    }
    drag.loop = requestAnimationFrame(tick)
  }

  function onUp(event: PointerEvent) {
    if (!press || event.pointerId !== press.pointer) return
    if (drag?.target !== undefined) {
      const { ids, target, ghost } = drag
      const { id } = press
      drop = () => land(id, ids, target, ghost)
    }
    stop()
  }

  /**
   * Draws the dropped plans in their new section, and moves every row there from where it was on the
   * screen. The dropped rows start at the lifted row, which they replace. With reduced motion they
   * only fade in.
   */
  function land(id: string, ids: string[], target: string, ghost: HTMLElement) {
    const items = () => [...besideList(area), ...area.querySelectorAll<HTMLElement>('.dash-notice, .dash-rows > li, .dash-rows ~ *')]
    const before = new Map(items().map((item) => [item, item.getBoundingClientRect().top]))
    const lifted = ghost.getBoundingClientRect().top
    const { boxShadow } = getComputedStyle(ghost)
    // Its styles keep the browser from scrolling to make up for the rows that change.
    area.dataset.landing = ''
    options.onDrop(ids, target)
    ghost.remove()
    undim()

    const still = reducedMotion()
    const timing = { duration: LAND_MS, easing: easeOut(area) }
    const drawn = items().map((item) => ({ item, plan: item.dataset.plan, box: item.getBoundingClientRect() }))
    const landed: HTMLElement[] = []
    const glides: Animation[] = []
    for (const { item, plan, box } of drawn) {
      if (plan && ids.includes(plan)) {
        landed.push(item)
        item.dataset.landed = plan === id ? 'first' : ''
        glides.push(item.animate(still ? { opacity: [0.35, 1] } : { transform: [`translateY(${lifted - box.top}px)`, 'none'], boxShadow: [boxShadow, 'none'] }, timing))
        continue
      }
      if (still) continue
      const from = before.get(item)
      if (from === undefined) glides.push(item.animate({ opacity: [0, 1] }, timing))
      else if (Math.abs(from - box.top) >= 1) glides.push(item.animate({ transform: [`translateY(${from - box.top}px)`, 'none'] }, timing))
    }
    const end = () => {
      if (settle !== end) return
      settle = null
      for (const glide of glides) glide.cancel()
      for (const item of landed) delete item.dataset.landed
      delete area.dataset.landing
    }
    settle = end
    void Promise.allSettled(glides.map((glide) => glide.finished)).then(end)
  }

  /** The places of the dragged rows show in full again. */
  function undim() {
    for (const row of area.querySelectorAll<HTMLElement>('[data-dragged]')) delete row.dataset.dragged
  }

  /** The click that follows the release of a dragging mouse is part of the drag, also when Escape ended it. */
  function swallowClick() {
    const drop = (click: MouseEvent) => {
      // One without a pointer is a key that sends a form.
      if (click.detail === 0) return
      click.preventDefault()
      click.stopImmediatePropagation()
    }
    const done = () => {
      window.removeEventListener('click', drop, true)
      window.removeEventListener('pointerdown', done, true)
      window.removeEventListener('pointerup', later)
    }
    const later = () => window.setTimeout(done)
    window.addEventListener('click', drop, true)
    window.addEventListener('pointerdown', done, true)
    window.addEventListener('pointerup', later)
  }

  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !drag) return
    event.preventDefault()
    event.stopPropagation()
    stop()
  }

  /** Ends the press, and the drag without a drop. */
  function stop() {
    if (!press) return
    window.clearTimeout(press.timer)
    if (drag && !press.touch) swallowClick()
    press = null
    listen(false)
    if (drag) {
      cancelAnimationFrame(drag.loop)
      if (!drop) drag.ghost.remove()
      drag.frame.remove()
      drag = null
    }
    delete document.documentElement.dataset.planDrag
    const dropped = drop
    drop = null
    if (!dropped) undim()
    // rowsStill() waits for this before it draws new rows. The click of this press comes first.
    window.setTimeout(() => {
      dropped?.()
      if (press) return
      delete area.dataset.dragging
      area.dispatchEvent(new Event('plandragend'))
    })
  }

  /** A held row must not scroll, and its release must not click. */
  function onTouch(event: TouchEvent) {
    if (!held || !event.cancelable) return
    event.preventDefault()
    if (event.type === 'touchend') held = false
  }
  /** Holding a title would open the browser's own menu for links, or drag the link itself. */
  function keepPress(event: Event) {
    if (event.type === 'dragstart' ? press : press?.touch) event.preventDefault()
  }

  area.addEventListener('pointerdown', onDown)
  area.addEventListener('touchmove', onTouch, { passive: false })
  area.addEventListener('touchend', onTouch, { passive: false })
  area.addEventListener('contextmenu', keepPress)
  area.addEventListener('dragstart', keepPress)
  return () => {
    stop()
    settle?.()
    area.removeEventListener('pointerdown', onDown)
    area.removeEventListener('touchmove', onTouch)
    area.removeEventListener('touchend', onTouch)
    area.removeEventListener('contextmenu', keepPress)
    area.removeEventListener('dragstart', keepPress)
  }
}

/** Selection, drag, empty sections, and the message after a move. Part of `dashboardRowsCss()`. */
export function dashboardDragCss(): string {
  return `
    .dash-row-head a { -webkit-touch-callout: none; }
    .dash-row[data-dragged] { opacity: 0.35; }
    html[data-plan-drag], html[data-plan-drag] * { cursor: grabbing !important; -webkit-user-select: none; user-select: none; }
    /* The dragged row: the row itself, lifted. It moves up and down only. */
    .dash-ghost {
      position: fixed;
      top: 0;
      z-index: 42;
      box-sizing: content-box;
      margin: 0 -10px;
      padding: 0 10px;
      border-radius: 12px;
      background: var(--canvas);
      box-shadow: 0 0 0 1px var(--line), 0 12px 32px rgba(0, 0, 0, 0.22);
      pointer-events: none;
    }
    .dash-ghost .dash-row { border-bottom: 0; }
    /* A dropped row on its way to its place looks like the lifted one, over the other rows and under the title bar. */
    .dash-list:is([data-landing], [data-live]) { overflow-anchor: none; }
    .dash-list .dash-row[data-landed] { position: relative; z-index: 3; margin: 0 -10px; padding: 0 10px; border-bottom-color: transparent; border-radius: 12px; background: var(--canvas); }
    .dash-list .dash-row[data-landed="first"] { z-index: 4; }
    .dash-ghost-count { position: absolute; top: -10px; left: -4px; display: grid; place-items: center; box-sizing: border-box; min-width: 24px; height: 24px; padding: 0 6px; border-radius: 999px; background: var(--primary); color: var(--on-primary); font-size: 13px; font-weight: 700; }
    /* The section a plan would go to. Under the title bar, over the rows. */
    .dash-drop {
      position: fixed;
      z-index: 5;
      box-sizing: border-box;
      border: 2px solid var(--accent);
      border-radius: 12px;
      background: color-mix(in srgb, var(--accent) 8%, transparent);
      pointer-events: none;
    }
    .dash-drop[hidden] { display: none; }

    /* Selection: a check in the ring's place, and the bar that acts on the selected plans. */
    .dash-check { display: grid; place-items: center; padding-top: 16px; }
    .dash-check input {
      appearance: none;
      display: block;
      width: 22px;
      height: 22px;
      margin: 0;
      border: 2px solid var(--dash-idle);
      border-radius: 50%;
      background: center / 14px no-repeat;
      cursor: pointer;
    }
    .dash-check input:checked {
      border-color: var(--brand-blue, #2563eb);
      background-color: var(--brand-blue, #2563eb);
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='3.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E");
    }
    .dash-check input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .dash-row[data-selected] { background: color-mix(in srgb, var(--accent) 8%, transparent); }
    :is(.dash-list[data-selecting], .dash-ghost:has(.dash-check)) .dash-chevron { visibility: hidden; }
    .dash-list[data-selecting] { padding-bottom: 88px; }
    .dash-selection {
      position: fixed;
      right: 16px;
      bottom: calc(16px + env(safe-area-inset-bottom, 0px));
      left: 16px;
      z-index: 30;
      display: flex;
      align-items: center;
      gap: var(--space-xs);
      box-sizing: border-box;
      max-width: 460px;
      margin: 0 auto;
      padding: 7px 7px 7px 18px;
      border: 1px solid var(--line);
      border-radius: 999px;
      background: var(--canvas);
      color: var(--ink);
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.2);
    }
    .dash-selection[hidden] { display: none; }
    .dash-selection p { flex: 1; min-width: 0; margin: 0; font-size: 15px; font-weight: 600; white-space: nowrap; }
    .dash-selection .plan-btn { flex: none; height: 44px; }

    .dash-group-empty { padding: 13px 0 14px; border-bottom: 1px solid var(--line); color: var(--muted); font-size: 14px; line-height: 1.5; }
    .dash-touch-only { display: none; }
    @media (pointer: coarse) {
      .dash-touch-only { display: inline; }
      .dash-mouse-only { display: none; }
    }

    .dash-toast {
      position: fixed;
      right: 16px;
      bottom: calc(24px + env(safe-area-inset-bottom, 0px));
      left: 16px;
      z-index: 43;
      width: fit-content;
      max-width: calc(100vw - 32px);
      margin: 0 auto;
      box-sizing: border-box;
      padding: 12px 18px;
      border-radius: 12px;
      background: var(--primary);
      color: var(--on-primary);
      font-size: 15px;
      font-weight: 500;
      line-height: 1.4;
      overflow-wrap: anywhere;
      pointer-events: none;
    }
    .dash-toast:empty { display: none; }
    .dash-list[data-selecting] ~ .dash-toast { bottom: calc(92px + env(safe-area-inset-bottom, 0px)); }

    @media (max-width: 720px) {
      .dash-selection .plan-btn { padding: 0 16px; }
    }
    /* On a narrow phone the count takes two lines, so it stays clear of the buttons. */
    @media (max-width: 374px) {
      .dash-selection { right: 8px; left: 8px; gap: 6px; padding-left: 14px; }
      .dash-selection p { font-size: 14px; line-height: 1.15; white-space: normal; }
      .dash-selection .plan-btn { padding: 0 12px; }
    }
`
}
