/**
 * Where the Messages pane sits, and the room it leaves the plan.
 *
 * The page scrolls the window and has parts fixed to it, so the pane does not wrap the page. It
 * publishes its size on the root element (`--pane-left`, `--pane-right`, `--pane-bottom`), and the
 * page keeps clear of it (src/planPage.css, client/planSelector.css).
 */

export type PaneSide = 'left' | 'right'
/** On a phone the pane lies at the bottom, at half or full height. */
export type SheetSize = 'half' | 'full'

export type PanePreference = {
  open: boolean
  side: PaneSide
  width: number
}

export type PaneRoom = 'compact' | 'narrow' | 'default' | 'wide'

export const DEFAULT_PANE_WIDTH = 360
export const MIN_PANE_WIDTH = 300
const MAX_PANE_WIDTH = 560
/** The plan keeps at least this much beside the pane. */
const MIN_PLAN_WIDTH = 400
/** Narrower windows have no room beside the plan. The same width is in client/planSelector.css. */
export const SHEET_QUERY = '(max-width: 719.98px)'

/** The contents (12px inset, 220px, 20px gap), the column, and its right gutter. */
const besideContents = (column: number) => 252 + column + 16
const COMPACT_ROOM = 560

const STORAGE_KEY = 'living-plan-messages-pane'

export function maxPaneWidth(windowWidth: number): number {
  return Math.max(MIN_PANE_WIDTH, Math.min(MAX_PANE_WIDTH, windowWidth - MIN_PLAN_WIDTH))
}

export function clampPaneWidth(width: number, windowWidth: number): number {
  return Math.round(Math.min(maxPaneWidth(windowWidth), Math.max(MIN_PANE_WIDTH, width)))
}

/** What fits in the room beside the pane: phone-sized blocks, the column alone, or the contents too. */
export function paneRoom(room: number): PaneRoom {
  if (room <= COMPACT_ROOM) return 'compact'
  if (room < besideContents(720)) return 'narrow'
  return room < besideContents(1120) ? 'default' : 'wide'
}

export function parsePanePreference(raw: string | null): PanePreference {
  const fallback: PanePreference = { open: false, side: 'right', width: DEFAULT_PANE_WIDTH }
  if (!raw) return fallback
  try {
    const saved = JSON.parse(raw) as Partial<PanePreference> | null
    return {
      open: saved?.open === true,
      side: saved?.side === 'left' ? 'left' : 'right',
      width: typeof saved?.width === 'number' && Number.isFinite(saved.width) ? saved.width : DEFAULT_PANE_WIDTH,
    }
  } catch {
    return fallback
  }
}

export function readPanePreference(): PanePreference {
  try {
    return parsePanePreference(window.localStorage.getItem(STORAGE_KEY))
  } catch {
    return parsePanePreference(null)
  }
}

/** Kept in this browser only: the better side depends on the screen. */
export function savePanePreference(preference: PanePreference): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(preference))
  } catch {
    // Storage is off. The pane still works for this page.
  }
}

/** Where a dragged sheet comes to rest. `part` is its share of the window, `speed` is px per move, down positive. */
export function sheetRest(part: number, speed: number, from: SheetSize): SheetSize | 'closed' {
  if (part < 0.28) return 'closed'
  if (speed > 8) return from === 'full' && part > 0.5 ? 'half' : 'closed'
  if (speed < -8) return 'full'
  return part > 0.68 ? 'full' : 'half'
}

/**
 * Gives the room back to the plan, for a page whose pane is closed or gone. `--pane-width` and
 * `--pane-height` stay: they size the pane's contents, which keep their shape while it slides away.
 */
export function clearPane(): void {
  const root = document.documentElement
  delete root.dataset.messagesPane
  delete root.dataset.paneRoom
  for (const name of ['--pane-left', '--pane-right', '--pane-bottom']) root.style.removeProperty(name)
}

export function publishSidePane(side: PaneSide, width: number): void {
  const root = document.documentElement
  root.dataset.messagesPane = 'side'
  root.dataset.paneRoom = paneRoom(root.clientWidth - width)
  root.style.setProperty('--pane-left', side === 'left' ? `${width}px` : '0px')
  root.style.setProperty('--pane-right', side === 'right' ? `${width}px` : '0px')
  root.style.setProperty('--pane-width', `${width}px`)
  root.style.removeProperty('--pane-bottom')
}

export function publishSheet(height: string): void {
  clearPane()
  document.documentElement.dataset.messagesPane = 'sheet'
  document.documentElement.style.setProperty('--pane-bottom', height)
  document.documentElement.style.setProperty('--pane-height', height)
}

/** The page's parts beside the plan measure the room again. */
export function announceRoom(): void {
  window.dispatchEvent(new Event('resize'))
}

/** The left and right edges of the room the plan has, in window pixels. */
export function planEdges(): { left: number; right: number } {
  const style = getComputedStyle(document.documentElement)
  const px = (name: string) => Number.parseFloat(style.getPropertyValue(name)) || 0
  return { left: px('--pane-left'), right: window.innerWidth - px('--pane-right') }
}

const READING_BLOCKS = ':is(h1, h2, h3, h4, p, li, figure, pre, table, label, input, textarea, button)'
let holding = 0

const planArticle = () => document.querySelector<HTMLElement>('[data-plan-rendered], .plan-document')

/** Remembers the block at the top of the view. The result scrolls it back to where it is now. */
function readingPlace(): (() => void) | null {
  const article = planArticle()
  if (!article || window.scrollY < 4 || article.closest('[hidden]')) return null
  const edge = document.querySelector('.view-bar')?.getBoundingClientRect().bottom ?? 0
  // The first block that starts in the upper half of the view. Without one, the block that fills it.
  const middle = (edge + window.innerHeight) / 2
  let block: Element | null = null
  for (const node of article.querySelectorAll(READING_BLOCKS)) {
    const rect = node.getBoundingClientRect()
    if (rect.height === 0 || rect.bottom <= edge) continue
    if (rect.top >= edge) {
      if (rect.top < middle || !block) block = node
      break
    }
    block ??= node
  }
  if (!block) return null
  const held = block
  const at = held.getBoundingClientRect()
  // A block cut by the edge keeps the same part of itself there. One below it keeps its distance.
  const part = at.top < edge ? (edge - at.top) / at.height : 0
  const gap = Math.max(0, at.top - edge)
  return () => {
    if (!held.isConnected) return
    const rect = held.getBoundingClientRect()
    const off = rect.top + part * rect.height - edge - gap
    if (Math.abs(off) >= 0.5) window.scrollBy({ top: off, left: 0, behavior: 'instant' })
  }
}

/**
 * Keeps the reading place while the plan wraps to another width: the block at the top of the view
 * stays there. Holds for `ms`, or until the person scrolls. Returns one correction, for a drag.
 */
export function keepReadingPlace(ms = 0): () => void {
  const turn = ++holding
  const correct = readingPlace()
  if (!correct) return () => {}
  if (ms > 0) {
    const until = performance.now() + ms
    const release = () => {
      if (turn === holding) holding += 1
    }
    const stop = new AbortController()
    for (const type of ['wheel', 'touchmove']) window.addEventListener(type, release, { passive: true, signal: stop.signal })
    const step = () => {
      if (turn !== holding) return stop.abort()
      correct()
      if (performance.now() < until) requestAnimationFrame(step)
      else stop.abort()
    }
    requestAnimationFrame(step)
  }
  return correct
}

/**
 * The Plan tab comes back at its old scroll position, which is another place in the text when the
 * pane changed the plan's width on the Workflow tab. The page's tab script sends both events.
 */
export function keepReadingPlaceAcrossTabs(): () => void {
  let left: { width: number; correct: () => void } | null = null
  const stop = new AbortController()
  const onLeave = () => {
    const correct = readingPlace()
    left = correct ? { width: planArticle()?.clientWidth ?? 0, correct } : null
  }
  const onReturn = () => {
    if (left && planArticle()?.clientWidth !== left.width) left.correct()
    left = null
  }
  window.addEventListener('living-plan-leave-plan', onLeave, { signal: stop.signal })
  window.addEventListener('living-plan-return-to-plan', onReturn, { signal: stop.signal })
  return () => stop.abort()
}
