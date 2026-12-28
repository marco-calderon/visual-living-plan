/**
 * Drag a plan row to another project, the same way on both dashboards. The local script inlines
 * `dragPlans` with `toString()`, so it is self-contained, and it draws with DOM calls only.
 */

export type PlanDragOptions = {
  enabled: () => boolean
  /** The plans that move with the row under the pointer: the selected ones, or only that one. */
  plansWith: (id: string) => string[]
  /** What the plans are called while they move: a title, or "3 plans". */
  label: (ids: string[]) => string
  projects: () => string[]
  /** The key of the project all of them are in, empty for "No project". Null when they are in several. */
  home: (ids: string[]) => string | null
  onStart?: () => void
  /** A finger held the row and let go without a drag. */
  onHold: (id: string) => void
  /** Dropped on a project, on "No project" (empty), or on "New project" (null). */
  onDrop: (ids: string[], project: string | null) => void
}

/**
 * A mouse drags at once. A finger must hold the row for a moment first, so a swipe still scrolls.
 * While a plan moves, a tray at the bottom of the window lists every project, and each section of
 * the list takes the plan too. The page scrolls when the plan is held near an edge. Escape, a second
 * finger, or a drop anywhere else puts it back. The tray is for a pointer only: the keyboard and
 * screen readers have "Move to project". `area` holds the list and stays while its rows change.
 * Returns a function that removes the listeners.
 */
export function dragPlans(area: HTMLElement, options: PlanDragOptions): () => void {
  const HOLD_MS = 350
  let press: { id: string; row: HTMLElement; x: number; y: number; touch: boolean; pointer: number; timer: number } | null = null
  let drag: {
    ids: string[]
    home: string | null
    ghost: HTMLElement
    frame: HTMLElement
    tray: HTMLElement | null
    /** False until the pointer leaves the place where the tray came up under it. */
    armed: boolean
    target: string | null | undefined
    x: number
    y: number
    at: number
    loop: number
  } | null = null
  /** The finger that is still down has held a row, so its release is no tap. */
  let held = false

  function element(className: string, text?: string): HTMLElement {
    const node = document.createElement('div')
    node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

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
    const row = event.target.closest<HTMLElement>('.dash-row')
    const id = row?.dataset.plan
    if (!row || !id) return
    const touch = event.pointerType !== 'mouse'
    // Also on the element itself: a selection draws the row again before the finger's last event.
    if (touch) event.target.addEventListener('touchend', onTouch as EventListener, { passive: false, once: true })
    press = { id, row, x: event.clientX, y: event.clientY, touch, pointer: event.pointerId, timer: touch ? window.setTimeout(lift, HOLD_MS) : 0 }
    listen(true)
  }

  function lift() {
    if (!press) return
    window.clearTimeout(press.timer)
    const ids = options.plansWith(press.id)
    const ghost = element('dash-ghost')
    ghost.setAttribute('aria-hidden', 'true')
    const ring = press.row.querySelector('.dash-ring')
    if (ids.length > 1) ghost.append(element('dash-ghost-count', String(ids.length)))
    else if (ring) ghost.append(ring.cloneNode(true))
    ghost.append(element('dash-ghost-name', options.label(ids)))
    const frame = element('dash-drop')
    frame.hidden = true
    document.body.append(frame, ghost)
    drag = { ids, home: options.home(ids), ghost, frame, tray: null, armed: false, target: undefined, x: press.x, y: press.y, at: performance.now(), loop: 0 }
    area.dataset.dragging = ''
    document.documentElement.dataset.planDrag = ''
    for (const row of area.querySelectorAll<HTMLElement>('.dash-row')) if (ids.includes(row.dataset.plan || '')) row.dataset.dragged = ''
    window.getSelection()?.removeAllRanges()
    if (press.touch) {
      held = true
      navigator.vibrate?.(10)
    }
    options.onStart?.()
    follow()
    drag.loop = requestAnimationFrame(tick)
  }

  function openTray() {
    if (!drag) return
    const tray = element('dash-tray')
    tray.setAttribute('aria-hidden', 'true')
    const places = element('dash-tray-list')
    const place = (name: string, text: string) => {
      const node = element('dash-tray-place', text)
      node.dataset.drop = name
      places.append(node)
      return node
    }
    for (const name of options.projects()) if (name.toLowerCase() !== drag.home) place(name, name)
    if (drag.home !== '') place('', 'No project')
    place('', 'New project').dataset.new = ''
    tray.append(element('dash-tray-title', 'Drop on a project'), places)
    document.body.append(tray)
    drag.tray = tray
  }

  function onMove(event: PointerEvent) {
    if (!press || event.pointerId !== press.pointer) return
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
    drag.x = event.clientX
    drag.y = event.clientY
    if (!drag.tray && far > 8) openTray()
    if (far > 48 || (drag.tray && drag.y < drag.tray.getBoundingClientRect().top)) drag.armed = true
    follow()
  }

  /** The head of the section an item of the list is in. */
  function headOf(item: Element | null): HTMLElement | null {
    let node = item
    while (node && !node.matches('.dash-group')) node = node.previousElementSibling
    return node as HTMLElement | null
  }

  /** Puts the plan at the pointer and marks what is under it. */
  function follow() {
    if (!drag || !press) return
    const { ghost, frame, tray, x, y } = drag
    const width = document.documentElement.clientWidth
    const box = ghost.getBoundingClientRect()
    // Above a finger, which would hide it, and beside a mouse pointer.
    const left = press.touch ? x - box.width / 2 : x + 12
    const top = press.touch ? y - box.height - 20 : y + 8
    ghost.style.transform = `translate(${Math.round(Math.max(8, Math.min(width - box.width - 8, left)))}px, ${Math.round(Math.max(8, Math.min(window.innerHeight - box.height - 8, top)))}px)`

    const under = document.elementFromPoint(x, y)
    const place = under?.closest<HTMLElement>('.dash-tray-place') ?? null
    drag.target = undefined
    let marked: HTMLElement | null = null
    if (place && tray?.contains(place) && drag.armed) {
      marked = place
      drag.target = place.dataset.new === '' ? null : place.dataset.drop
    }
    for (const node of tray?.querySelectorAll<HTMLElement>('[data-over]') ?? []) if (node !== marked) delete node.dataset.over
    if (marked) marked.dataset.over = ''

    const item = under && area.contains(under) ? under.closest('.dash-rows > li') : null
    const head = headOf(item)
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

  /** Scrolls the page, or a long tray, while the plan is held near its edge. */
  function tick(now: number) {
    if (!drag || !press) return
    const step = (Math.min(50, now - drag.at) / 1000) * 900
    drag.at = now
    const edge = 56
    const { x, y, tray } = drag
    const pull = (top: number, bottom: number) => (y < top + edge ? -Math.min(1, (top + edge - y) / edge) : y > bottom - edge ? Math.min(1, (y - bottom + edge) / edge) : 0)
    // Not before the plan has moved: a hold near an edge must stay where it is.
    if (tray) {
      const box = tray.getBoundingClientRect()
      const places = tray.querySelector('.dash-tray-list')
      if (y >= box.top && x >= box.left && x <= box.right) {
        if (places && drag.armed && places.scrollHeight > places.clientHeight) {
          const list = places.getBoundingClientRect()
          places.scrollTop += pull(list.top, list.bottom) * step * 0.4
        }
      } else {
        const bar = document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 0
        const by = pull(Math.max(0, bar), box.top)
        if (by !== 0) window.scrollBy({ top: by * step, behavior: 'instant' })
      }
      follow()
    }
    drag.loop = requestAnimationFrame(tick)
  }

  function onUp(event: PointerEvent) {
    if (!press || event.pointerId !== press.pointer) return
    const { id, touch } = press
    const done = drag
    if (done && !touch) {
      // The click that follows the release is part of the drag. One without a pointer is a key that sends a form.
      const drop = (click: MouseEvent) => {
        if (click.detail === 0) return
        click.preventDefault()
        click.stopImmediatePropagation()
      }
      window.addEventListener('click', drop, true)
      window.setTimeout(() => window.removeEventListener('click', drop, true))
    }
    stop()
    if (!done) return
    if (!done.tray) {
      if (touch) options.onHold(id)
    } else if (done.target !== undefined) options.onDrop(done.ids, done.target)
  }

  function onKey(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !drag) return
    event.preventDefault()
    event.stopPropagation()
    stop()
  }

  /** Ends the press, and the drag without a drop. */
  function stop() {
    if (press) window.clearTimeout(press.timer)
    press = null
    listen(false)
    if (!drag) return
    cancelAnimationFrame(drag.loop)
    drag.ghost.remove()
    drag.frame.remove()
    drag.tray?.remove()
    drag = null
    delete area.dataset.dragging
    delete document.documentElement.dataset.planDrag
    for (const row of area.querySelectorAll<HTMLElement>('[data-dragged]')) delete row.dataset.dragged
    // rowsStill() waits for this before it draws new rows.
    area.dispatchEvent(new Event('plandragend'))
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
    .dash-ghost {
      position: fixed;
      top: 0;
      left: 0;
      z-index: 42;
      display: flex;
      align-items: center;
      gap: 12px;
      box-sizing: border-box;
      max-width: min(340px, calc(100vw - 16px));
      height: 48px;
      padding: 0 16px;
      border: 1px solid var(--line);
      border-radius: 12px;
      background: var(--canvas);
      color: var(--ink);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.22);
      pointer-events: none;
    }
    .dash-ghost .dash-ring { flex: none; }
    .dash-ghost-name { overflow: hidden; font-size: 16px; font-weight: 500; text-overflow: ellipsis; white-space: nowrap; }
    .dash-ghost-count { display: grid; place-items: center; flex: none; min-width: 24px; height: 24px; box-sizing: border-box; padding: 0 6px; border-radius: 999px; background: var(--primary); color: var(--on-primary); font-size: 13px; font-weight: 700; }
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
    .dash-tray {
      position: fixed;
      bottom: 20px;
      left: 50%;
      z-index: 41;
      box-sizing: border-box;
      width: min(760px, calc(100vw - 32px));
      padding: 14px 16px 16px;
      border: 1px solid var(--line);
      border-radius: 16px;
      background: var(--canvas);
      color: var(--ink);
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.18);
      transform: translateX(-50%);
      animation: dash-tray-in 200ms var(--ease-out);
    }
    @keyframes dash-tray-in { from { opacity: 0; translate: 0 24px; } }
    .dash-tray-title { margin-bottom: 10px; color: var(--muted); font-size: 14px; font-weight: 600; line-height: 1.4; }
    .dash-tray-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(136px, 1fr)); gap: 8px; max-height: min(232px, 32dvh); overflow-y: auto; }
    .dash-tray-place {
      box-sizing: border-box;
      height: 52px;
      padding: 0 14px;
      overflow: hidden;
      border: 1px solid var(--hairline-strong);
      border-radius: 12px;
      font-size: 15px;
      font-weight: 500;
      line-height: 50px;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .dash-tray-place[data-new] { border-style: dashed; }
    .dash-tray-place[data-over] { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 12%, transparent); box-shadow: inset 0 0 0 1px var(--accent); }

    /* Selection: a check in the ring's place, and the bar that acts on the selected plans. */
    .dash-check { display: grid; place-items: center; height: 45px; }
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
    .dash-list[data-selecting] .dash-chevron { visibility: hidden; }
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
      .dash-tray { bottom: 0; width: 100%; padding-bottom: calc(20px + env(safe-area-inset-bottom, 0px)); border-width: 1px 0 0; border-radius: 16px 16px 0 0; }
      .dash-selection .plan-btn { padding: 0 16px; }
    }
    @media (prefers-reduced-motion: reduce) {
      .dash-tray { animation: none; }
    }
`
}
