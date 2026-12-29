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
/** How long a restored place is held while the pane still moves: out on one side, then in on the other. */
const RESTORE_HOLD_MS = 600
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '])
let holding = 0

/**
 * The block at the top of the view, and where it is there. Plain data, so the page's tab script can
 * keep it in the browser history. The block is known by its text, because blocks above it can come and
 * go while the page loads or the agent edits. `index` and `count` are over the plan's reading blocks.
 */
export type ReadingPlace = { text: string; index: number; count: number; part: number; gap: number; width: number }

const blockText = (block: Element) => `${block.tagName} ${(block.textContent ?? '').trim().slice(0, 120)}`.trim()

/** The block with the kept text, the nearest one when several have it. Else the one at the kept index, while the count is the same. */
function placedBlock(article: Element, { text, index, count }: ReadingPlace): Element | null {
  const blocks = [...article.querySelectorAll(READING_BLOCKS)]
  let found: Element | null = null
  let distance = Infinity
  // A tag alone, such as an empty field, names no block.
  if (text.includes(' ')) {
    for (const [at, block] of blocks.entries()) {
      const away = Math.abs(at - index)
      if (away < distance && blockText(block) === text) {
        found = block
        distance = away
      }
    }
  }
  return found ?? (blocks.length === count ? (blocks[index] ?? null) : null)
}

const planArticle = () => document.querySelector<HTMLElement>('[data-plan-rendered], .plan-document')
/** Where the bar's bottom is while it shows, so a place reads the same when src/hideBars.ts has it away. */
const barBottom = () => {
  const bar = document.querySelector<HTMLElement>('.view-bar')
  return bar ? bar.offsetTop + bar.offsetHeight : 0
}

function findReadingPlace(): { place: ReadingPlace; block: Element } | null {
  const article = planArticle()
  if (!article || window.scrollY < 4 || article.closest('[hidden]')) return null
  const edge = barBottom()
  // The first block that starts in the upper half of the view. Without one, the block that fills it.
  const middle = (edge + window.innerHeight) / 2
  const blocks = [...article.querySelectorAll(READING_BLOCKS)]
  let index = -1
  for (const [at, node] of blocks.entries()) {
    const rect = node.getBoundingClientRect()
    if (rect.height === 0 || rect.bottom <= edge) continue
    if (rect.top >= edge) {
      if (rect.top < middle || index === -1) index = at
      break
    }
    if (index === -1) index = at
  }
  const block = blocks[index]
  if (!block) return null
  const at = block.getBoundingClientRect()
  return {
    block,
    place: {
      text: blockText(block),
      index,
      count: blocks.length,
      // A block cut by the edge keeps the same part of itself there. One below it keeps its distance.
      part: at.top < edge ? (edge - at.top) / at.height : 0,
      gap: Math.max(0, at.top - edge),
      width: article.clientWidth,
    },
  }
}

function scrollToPlace(block: Element, { part, gap }: ReadingPlace): void {
  if (!block.isConnected) return
  const rect = block.getBoundingClientRect()
  const off = rect.top + part * rect.height - barBottom() - gap
  if (Math.abs(off) >= 0.5) window.scrollBy({ top: off, left: 0, behavior: 'instant' })
}

/** Repeats `correct` in every frame for `ms`, or until the person scrolls or a jump starts. */
function hold(correct: () => void, ms: number): void {
  const turn = ++holding
  const until = performance.now() + ms
  const stop = new AbortController()
  const release = () => {
    if (turn === holding) releaseReadingPlace()
  }
  for (const type of ['wheel', 'touchmove']) window.addEventListener(type, release, { passive: true, signal: stop.signal })
  const onKey = (event: KeyboardEvent) => {
    const typing = event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches('input, textarea, select'))
    if (!typing && SCROLL_KEYS.has(event.key)) release()
  }
  window.addEventListener('keydown', onKey, { signal: stop.signal })
  const step = () => {
    if (turn !== holding) return stop.abort()
    correct()
    if (performance.now() < until) requestAnimationFrame(step)
    else stop.abort()
  }
  requestAnimationFrame(step)
}

/** Lets go of the place, for a scroll that goes somewhere else. */
function releaseReadingPlace(): void {
  holding += 1
}

/**
 * Keeps the reading place while the plan wraps to another width: the block at the top of the view
 * stays there. Holds for `ms`, or until the person scrolls. Returns one correction, for a drag.
 */
export function keepReadingPlace(ms = 0): () => void {
  releaseReadingPlace()
  const found = findReadingPlace()
  if (!found) return () => {}
  const correct = () => scrollToPlace(found.block, found.place)
  if (ms > 0) hold(correct, ms)
  return correct
}

/** Scrolls to a place kept at another width. False when the plain scroll position is still right. */
function restoreReadingPlace(place: ReadingPlace): boolean {
  // The pane can still hold the place the person was at before this one.
  releaseReadingPlace()
  const article = planArticle()
  if (!article || article.closest('[hidden]')) return false
  const moving = document.documentElement.getAnimations().length > 0
  if (article.clientWidth === place.width && !moving) return false
  const block = placedBlock(article, place)
  if (!block || block.getBoundingClientRect().height === 0) return false
  const correct = () => scrollToPlace(block, place)
  correct()
  if (moving) hold(correct, RESTORE_HOLD_MS)
  return true
}

/**
 * For the page's tab script (src/render.ts, src/bindPlanChrome.ts). The Plan tab and Back return to
 * an old scroll position, which is another place in the text once the pane changed the plan's width.
 */
export type PlanReading = {
  place: () => ReadingPlace | null
  restore: (place: ReadingPlace) => boolean
  release: () => void
}

export function shareReadingPlace(): () => void {
  const page = window as Window & { livingPlanReading?: PlanReading }
  page.livingPlanReading = { place: () => findReadingPlace()?.place ?? null, restore: restoreReadingPlace, release: releaseReadingPlace }
  return () => {
    delete page.livingPlanReading
  }
}
