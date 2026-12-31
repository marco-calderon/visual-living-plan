import { reducedMotion } from './dashboardMotion'
import type { PlanChange } from './liveChanges'
import { copyIcon, DRAW, highlight, LEAVE_MS, Motion, MOVE, type OldIcon } from './liveMotion'

/** How the list looked before a live change. */
export type ListPicture = {
  changes: Map<string, PlanChange>
  boxes: Map<HTMLElement, DOMRect>
  icons: Map<string, OldIcon>
  /** The dashes of each plan's ring. */
  rings: Map<string, string>
  /** The columns of steps the green line had reached. */
  reached: Set<Element>
  /** On a scrolled page, the boxes with no movement in them: what the person reads keeps its place when rows above it come or go. */
  layout: Map<HTMLElement, DOMRect> | null
  scroll: number
  /** A menu is open on a project or a plan. It must not lag behind its button, so nothing moves. */
  still: boolean
}

const ITEMS = '.dash-notice, .dash-rows > li, .dash-rows ~ *'

const iconKey = (plan: string, step: string) => `${plan}/${step}`

function iconsOf(row: HTMLElement): Array<{ key: string; step: HTMLElement; icon: SVGElement }> {
  return Array.from(row.querySelectorAll<HTMLElement>('.progress-step')).flatMap((step) => {
    const icon = step.querySelector<SVGElement>(':scope > svg')
    return icon ? [{ key: iconKey(row.dataset.plan!, step.dataset.step!), step, icon }] : []
  })
}

/** From the top of an item to the top of the next one. */
function extents(items: Array<[HTMLElement, DOMRect]>): Map<HTMLElement, number> {
  return new Map(items.map(([item, box], index) => [item, Math.max(box.height, (items[index + 1]?.[1].top ?? 0) - box.top)]))
}

/**
 * How much taller the list got above the first line that can be read. A change of order alone is 0: the page stays
 * where it is. `scroll` is the scroll position before the change. The browser can have moved it since, when the page got shorter.
 */
function growthAbove(before: Map<HTMLElement, DOMRect>, items: HTMLElement[], scroll: number): number {
  const line = document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 0
  const now = items.map((item): [HTMLElement, DOMRect] => [item, item.getBoundingClientRect()])
  const old = extents(Array.from(before))
  const extent = extents(now)
  const shift = window.scrollY - scroll
  /** The first project's heading has less space above it, so it changes when another project becomes the first. */
  const isHeading = ([item]: [HTMLElement, DOMRect]) => item.matches('.dash-group')
  const oldFirst = Array.from(before).find(isHeading)?.[0]
  const newFirst = now.find(isHeading)?.[0]
  const grown = (item: HTMLElement) => item.getBoundingClientRect().height - before.get(item)!.height
  let by = 0
  for (const [item, box] of before) {
    if (!item.isConnected) {
      if (box.bottom <= line + 1) by -= old.get(item)!
    } else if (item !== oldFirst && item === newFirst) {
      // The whole first project went away above the line.
      if (!oldFirst?.isConnected && box.top <= line + 1) by += grown(item)
    } else if ((item !== oldFirst || item === newFirst) && box.bottom <= line + 1) by += grown(item)
  }
  for (const [item, box] of now) {
    if (before.has(item) || box.top + shift > line + by + 1) continue
    by += extent.get(item)!
    // A new project came in above the line, before the one that was the first.
    if (item === newFirst && oldFirst?.isConnected) by += grown(oldFirst)
  }
  return by
}

const ringOf = (row: Element) => row.querySelector<SVGElement>('.dash-ring [stroke-dasharray]')

/** Shows a live change of the rows in General. `area` holds the list and stays while its rows change. */
export class ListMotion {
  private motion = new Motion()

  /** Before the change is drawn. Rows that still move are measured where they are now. */
  before(area: HTMLElement, changes: Map<string, PlanChange>): ListPicture | null {
    // A drop moves its rows itself.
    if (area.hidden || area.dataset.landing !== undefined || area.dataset.dragging !== undefined) return null
    const items = Array.from(area.querySelectorAll<HTMLElement>(ITEMS))
    const boxes = new Map(items.map((item) => [item, item.getBoundingClientRect()]))
    this.end()
    if (reducedMotion() || !area.querySelector('.dash-rows > .dash-row, .dash-rows > .dash-group')) return null
    const icons = new Map<string, OldIcon>()
    const rings = new Map<string, string>()
    const reached = new Set<Element>()
    for (const row of area.querySelectorAll<HTMLElement>('.dash-row')) {
      const change = changes.get(row.dataset.plan!)
      if (!change) continue
      for (const { key, step, icon } of iconsOf(row)) if (change.steps.has(step.dataset.step!)) icons.set(key, copyIcon(icon))
      for (const column of row.querySelectorAll('.progress-steps li[data-reached]')) reached.add(column)
      const dashes = ringOf(row)?.getAttribute('stroke-dasharray')
      if (dashes) rings.set(row.dataset.plan!, dashes)
    }
    // The browser would do this after the rows are measured. Safari does not do it at all, and a scroll from here stops its swipe.
    const holds = window.scrollY > 0 && CSS.supports('overflow-anchor', 'none')
    if (holds) area.dataset.live = ''
    const layout = holds ? new Map(items.map((item) => [item, item.getBoundingClientRect()])) : null
    return { changes, boxes, icons, rings, reached, layout, scroll: window.scrollY, still: area.querySelector('[data-popup-open]') !== null }
  }

  /** After the change is drawn, before it is painted. */
  after(area: HTMLElement, { changes, boxes, icons, rings, reached, layout, scroll, still }: ListPicture): void {
    const { motion } = this
    motion.after(() => delete area.dataset.live)
    if (layout) {
      const top = scroll + growthAbove(layout, Array.from(area.querySelectorAll<HTMLElement>(ITEMS)), scroll)
      if (Math.abs(top - window.scrollY) >= 1) window.scrollTo({ top, behavior: 'instant' })
    }
    const inSight = (box: DOMRect) => box.bottom > 0 && box.top < window.innerHeight
    const gone = Array.from(boxes).filter(([item, box]) => !item.isConnected && item.matches('.dash-row, .dash-group') && inSight(box))
    for (const [item, box] of gone) this.leave(area, item, box)

    const wait = gone.length > 0 ? LEAVE_MS : 0
    let changedSection = false
    const items = Array.from(area.querySelectorAll<HTMLElement>(ITEMS)).map((item) => ({ item, box: item.getBoundingClientRect() }))
    /** Sections cross. The one with the change is over the others. */
    const sections = items.map(({ item }, index) => {
      if (item.matches('.dash-group')) {
        const rest = items.slice(index + 1)
        const end = rest.findIndex((other) => other.item.matches('.dash-group'))
        changedSection = rest.slice(0, end < 0 ? undefined : end).some((other) => changes.has(other.item.dataset.plan ?? ''))
      }
      return changedSection
    })
    items.forEach(({ item, box }, index) => {
      const from = boxes.get(item)
      if (!from) {
        if (inSight(box)) motion.enter(item, 100)
      } else if (!still) {
        const by = from.top - box.top
        if (Math.abs(by) < 1 || !(inSight(from) || inSight(box))) return
        item.dataset.moving = sections[index] ? 'over' : ''
        motion.after(() => delete item.dataset.moving)
        motion.move(item, { transform: [`translateY(${by}px)`, 'none'] }, { ...MOVE, delay: wait })
      }
    })

    for (const { item: row } of items) {
      const change = changes.get(row.dataset.plan ?? '')
      if (!change || !row.matches('.dash-row')) continue
      highlight(row, '::before')
      if (change.added) continue
      for (const { key, step, icon } of iconsOf(row)) {
        const old = icons.get(key)
        const status = step.dataset.status
        if (old) motion.swapIcon(old, icon, step.closest('li')!, status === 'active' || status === 'asks')
      }
      for (const column of row.querySelectorAll('.progress-steps li[data-reached]')) {
        if (!reached.has(column)) motion.move(column, { backgroundSize: ['0% 100%', '100% 100%'] }, { ...DRAW, pseudoElement: '::before' })
      }
      const ring = ringOf(row)
      const dashes = rings.get(row.dataset.plan!)
      const now = ring?.getAttribute('stroke-dasharray')
      if (ring && dashes && now && now !== dashes) motion.move(ring, { strokeDasharray: [dashes, now] }, { duration: 300 })
    }
    motion.run()
  }

  /** A copy of a row that is gone fades out at its old place. */
  private leave(area: HTMLElement, item: HTMLElement, box: DOMRect): void {
    const list = document.createElement('ul')
    list.className = 'dash-rows dash-leaving'
    list.setAttribute('aria-hidden', 'true')
    list.inert = true
    const copy = item.cloneNode(true) as HTMLElement
    for (const name of ['data-plan', 'data-project', 'data-changed', 'data-moving']) copy.removeAttribute(name)
    for (const named of copy.querySelectorAll('[id]')) named.removeAttribute('id')
    list.append(copy)
    Object.assign(list.style, { top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px`, height: `${box.height}px` })
    // Outside the list, whose children are React's.
    area.after(list)
    this.motion.after(() => list.remove())
    this.motion.move(list, { opacity: [1, 0] }, { duration: 150 })
  }

  /** Rows wait while the mouse or a finger is down, so that a click ends on the row where it began. Returns a function that stops this. */
  holdForPress(area: HTMLElement): () => void {
    const resume = () => {
      window.removeEventListener('pointerup', later)
      window.removeEventListener('pointercancel', later)
      window.removeEventListener('pointermove', check)
      this.motion.resume()
    }
    // The click comes after the release.
    const later = () => window.setTimeout(resume)
    // The button came up where the page could not see it, for example under a context menu.
    const check = (event: PointerEvent) => {
      if (event.buttons === 0) resume()
    }
    const press = () => {
      this.motion.pause()
      window.addEventListener('pointerup', later)
      window.addEventListener('pointercancel', later)
      window.addEventListener('pointermove', check)
    }
    area.addEventListener('pointerdown', press, true)
    return () => {
      area.removeEventListener('pointerdown', press, true)
      resume()
    }
  }

  end(): void {
    this.motion.end()
  }
}
