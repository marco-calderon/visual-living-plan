/** Movement of the dashboard's rows from one place in the list to another. DOM calls only, over whatever draws the rows. */

export const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** `--ease-out` of the page, for `element.animate`, which reads no variables. */
export const easeOut = (area: Element) => getComputedStyle(area).getPropertyValue('--ease-out').trim() || 'ease-out'

/** What is above and under the list on the page. It moves too when the page gets shorter at its end. */
export const besideList = (area: Element) =>
  Array.from(area.parentElement?.children ?? []).filter((item): item is HTMLElement => item !== area && item instanceof HTMLElement && getComputedStyle(item).position !== 'fixed')

export type SectionFold = {
  key: string
  /** Goes back the way it came. */
  turn: () => void
  /** Jumps to the end. */
  end: () => void
}

/**
 * Grows or shrinks one section, with its rows in the list both times. An edge moves over the rows,
 * and all that is below them moves with that edge. `done` is called at the end, and takes the rows
 * of a section that is now closed out of the list before it returns. Null when there is nothing to move.
 */
export function foldSection(area: HTMLElement, key: string, opening: boolean, done: () => void): SectionFold | null {
  const items = Array.from(area.querySelectorAll<HTMLElement>('.dash-rows > li, .dash-rows ~ *'))
  const head = items.findIndex((item) => item.matches('.dash-group') && item.dataset.project === key)
  if (head < 0) return null
  const next = items.findIndex((item, index) => index > head && !item.matches('.dash-rows > li:not(.dash-group)'))
  const rows = items.slice(head + 1, next < 0 ? undefined : next)
  const below = next < 0 ? [] : items.slice(next)
  if (rows.length === 0) return null

  const boxes = rows.map((row) => row.getBoundingClientRect())
  const top = boxes[0]!.top
  const height = boxes.at(-1)!.bottom - top
  // What is past the end of the window needs no time.
  const travel = Math.max(1, Math.min(height, window.innerHeight - top))
  // Near the end of the page, the shorter page puts everything lower in the window.
  const shorter = Math.max(0, document.documentElement.scrollHeight - height - window.innerHeight)
  const lower = opening ? 0 : Math.max(0, window.scrollY - shorter)

  const timing = { duration: 200, easing: easeOut(area), fill: 'both' as const }
  const moves: Animation[] = []
  /** The frames are written from closed to open. */
  const move = (item: Element, frames: Keyframe[]) => {
    const played = opening ? frames : frames.map((frame) => ({ ...frame, offset: 1 - (frame.offset as number) })).reverse()
    moves.push(item.animate(played, timing))
  }
  const shift = (item: Element, closed: number, open: number) =>
    move(item, [
      { transform: `translateY(${closed}px)`, offset: 0 },
      { transform: `translateY(${open}px)`, offset: 1 },
    ])

  rows.forEach((row, index) => {
    const box = boxes[index]!
    const from = box.top - top
    if (from >= travel) return
    // A row can reach past the list at its sides, as its buttons do.
    const hidden = `inset(0 -20px ${box.height}px -20px)`
    const shown = 'inset(0 -20px 0 -20px)'
    // Past the end of the window the edge stops inside the row.
    const until = Math.min(1, (from + box.height) / travel)
    const last = from + box.height > travel ? `inset(0 -20px ${from + box.height - travel}px -20px)` : shown
    move(row, [
      { clipPath: hidden, offset: 0 },
      { clipPath: hidden, offset: from / travel },
      { clipPath: last, offset: until },
      { clipPath: last, offset: 1 },
    ])
  })
  for (const item of below) shift(item, lower - height, travel - height)
  if (lower > 0) {
    for (const item of [...besideList(area), ...area.querySelectorAll('.dash-notice'), ...items.slice(0, head + 1), ...rows]) shift(item, lower, 0)
  }

  let ended = false
  const end = () => {
    if (ended) return
    ended = true
    done()
    for (const one of moves) one.cancel()
  }
  void Promise.allSettled(moves.map((one) => one.finished)).then(end)
  return { key, turn: () => moves.forEach((one) => one.reverse()), end }
}

/** How long the old view waits for the canvas's code, so that the canvas and not its loading text comes in. */
const CODE_WAIT_MS = 200

let zooms = 0

/**
 * Changes the page between General and Detailed: the old view fades out and the new one grows into
 * place, from the pictures the browser takes of both. The styles are in client/dashboard/dashboard.css,
 * and `data-zoom` on the root, the view that comes in, turns them on. `show` draws the new view at once.
 */
export function zoomToView(view: string, show: () => void, code?: Promise<unknown>): void {
  if (!document.startViewTransition || reducedMotion()) return show()
  const root = document.documentElement
  const zoom = ++zooms
  root.dataset.zoom = view
  // The view buttons are pictures of their own only where they are at the same place in both views, with nothing over them.
  root.toggleAttribute('data-zoom-still', window.scrollY === 0 && !document.querySelector(':popover-open'))
  const change = document.startViewTransition(async () => {
    if (code) await Promise.race([code, new Promise((done) => setTimeout(done, CODE_WAIT_MS))])
    show()
  })
  // The browser gives a press on the pictures to the root. It ends the zoom, and goes to what is under it.
  const pass = (event: MouseEvent) => {
    if (event.target !== root) return
    const under = document.elementFromPoint(event.clientX, event.clientY)
    if (!under || under === root) return
    under.closest<HTMLElement>('input')?.focus()
    // The same click, so that Command or Control on a link still opens a tab.
    under.dispatchEvent(new MouseEvent('click', event))
  }
  const press = (event: Event) => {
    change.skipTransition()
    if (event.target === root) window.addEventListener('click', pass, { once: true })
  }
  window.addEventListener('pointerdown', press)
  const end = () => {
    window.removeEventListener('pointerdown', press)
    if (zoom !== zooms) return
    delete root.dataset.zoom
    root.removeAttribute('data-zoom-still')
  }
  change.finished.then(end, end)
  // A second click ends this one early, which is no error.
  change.ready.catch(() => undefined)
}
