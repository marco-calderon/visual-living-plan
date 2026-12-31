import { reducedMotion } from '../../src/dashboardMotion.ts'
import type { PlanChange } from '../../src/liveChanges.ts'
import { copyIcon, DRAW, highlight, LEAVE_MS, Motion, MOVE, type OldIcon } from '../../src/liveMotion.ts'

type Place = { transform: string; width: string; height: string }
type Line = {
  svg: SVGSVGElement
  /** How far a movement has it from its place now. */
  off: { x: number; y: number }
  path: string
  stroke: string
  marker: string | null
}

/** How the diagrams looked before a live change. */
type FlowPicture = {
  changes: Map<string, PlanChange>
  nodes: Map<string, { node: HTMLElement; at: Place }>
  lines: Map<string, Line>
  icons: Map<string, OldIcon>
  view: string
}

/** The projects on the canvas, by the id of their frame, each with the ids of its plans. */
export type FlowSection = { id: string; plans: string[] }

/** React Flow draws new nodes a moment after its parent. When nothing on it changes, there is nothing to wait for. */
const WAIT_MS = 500
/** New cards come in when the others have made room. */
const ENTER_MS = 180

/** Nodes and lines are named `<plan>/<step or link>`, and a plan's name line is `plan:<plan>`. */
const planOf = (id: string) => id.replace(/^plan:/, '').split('/')[0]!

function placeOf(node: Element): Place {
  const { transform, width, height } = getComputedStyle(node)
  return { transform, width, height }
}

const iconOf = (node: Element) => node.querySelector<SVGElement>('.rf-step-status > svg:first-child')

/** How far a line has to start from its new place. Null when it has another shape now. */
function shiftOf(from: string, to: string): { x: number; y: number } | null {
  const numbers = (path: string) => path.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? []
  const before = numbers(from)
  const now = numbers(to)
  if (before.length !== now.length || before.length < 2) return null
  const x = before[0]! - now[0]!
  const y = before[1]! - now[1]!
  return before.every((value, index) => Math.abs(value - now[index]! - (index % 2 === 0 ? x : y)) < 0.5) ? { x, y } : null
}

/** Shows a live change on React Flow diagrams: the canvas of Detailed, and the diagram of an open row. */
export class FlowMotion {
  private motion = new Motion()
  private waiting: (() => void) | null = null

  /** Before the change is drawn. Cards that still move are measured where they are now. */
  before(host: HTMLElement, changes: Map<string, PlanChange>): FlowPicture | null {
    const nodes = new Map(Array.from(host.querySelectorAll<HTMLElement>('.react-flow__node[data-id]'), (node) => [node.dataset.id!, { node, at: placeOf(node) }]))
    const viewport = host.querySelector('.react-flow__viewport')
    const view = viewport ? getComputedStyle(viewport).transform : ''
    const lines = this.lines(host)
    this.end()
    if (reducedMotion() || nodes.size === 0) return null
    const icons = new Map<string, OldIcon>()
    for (const [plan, { steps }] of changes) {
      for (const step of steps) {
        const icon = nodes.has(`${plan}/${step}`) ? iconOf(nodes.get(`${plan}/${step}`)!.node) : null
        if (icon) icons.set(`${plan}/${step}`, copyIcon(icon))
      }
    }
    return { changes, nodes, lines, icons, view }
  }

  private lines(host: HTMLElement): Map<string, Line> {
    const lines = new Map<string, Line>()
    for (const edge of host.querySelectorAll<SVGGElement>('.react-flow__edge[data-id]')) {
      const path = edge.querySelector<SVGPathElement>('.react-flow__edge-path')
      const svg = edge.ownerSVGElement
      if (!path || !svg) continue
      const { e: x, f: y } = new DOMMatrixReadOnly(getComputedStyle(svg).transform)
      lines.set(edge.dataset.id!, { svg, off: { x, y }, path: path.getAttribute('d') ?? '', stroke: path.style.stroke, marker: path.getAttribute('marker-end') })
    }
    return lines
  }

  /** Waits until React Flow has drawn the change, and moves everything before that is painted. `moveView` when nobody chose the view. */
  after(host: HTMLElement, picture: FlowPicture, sections: FlowSection[], moveView: boolean): void {
    let frame = 0
    const drawn = new MutationObserver(() => {
      drawn.disconnect()
      // The cards and the lines are drawn one after the other. A frame starts after both, and before the paint.
      frame = requestAnimationFrame(() => {
        stop()
        this.play(host, picture, sections, moveView)
      })
    })
    const timer = window.setTimeout(() => stop(), WAIT_MS)
    const stop = () => {
      this.waiting = null
      window.clearTimeout(timer)
      cancelAnimationFrame(frame)
      drawn.disconnect()
    }
    this.waiting = stop
    drawn.observe(host.querySelector('.react-flow__viewport') ?? host, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class', 'd'] })
  }

  private play(host: HTMLElement, { changes, nodes: before, lines: oldLines, icons, view }: FlowPicture, sections: FlowSection[], moveView: boolean): void {
    const { motion } = this
    const nodes = Array.from(host.querySelectorAll<HTMLElement>('.react-flow__node[data-id]'), (node) => ({ id: node.dataset.id!, node, at: placeOf(node) }))
    const lines = this.lines(host)
    const ids = new Set(nodes.map(({ id }) => id))
    const goneNodes = Array.from(before).filter(([id]) => !ids.has(id))
    const goneLines = Array.from(oldLines).filter(([id]) => !lines.has(id))
    const wait = goneNodes.length > 0 ? LEAVE_MS : 0
    const move = { ...MOVE, delay: wait }
    let moved = false

    for (const [, { node }] of goneNodes) this.leave(host.querySelector('.react-flow__nodes'), node)
    for (const [, { svg }] of goneLines) this.leave(host.querySelector('.react-flow__edges'), svg)

    const viewport = host.querySelector('.react-flow__viewport')
    if (viewport && moveView) {
      const to = getComputedStyle(viewport).transform
      if (to !== view) motion.move(viewport, { transform: [view, to] }, move)
    }

    for (const { id, node, at } of nodes) {
      const from = before.get(id)?.at
      if (!from) motion.enter(node, ENTER_MS, at.transform)
      else if (from.transform !== at.transform || from.width !== at.width || from.height !== at.height) {
        moved = true
        motion.move(node, [from, at], move)
      }
      const change = changes.get(planOf(id))
      const step = id.slice(id.indexOf('/') + 1)
      if (!change || !id.includes('/') || !(change.added || change.steps.has(step))) continue
      highlight(node, '::after')
      const icon = iconOf(node)
      const old = icons.get(id)
      const card = node.querySelector<HTMLElement>('.rf-step')
      if (icon && old && card) motion.swapIcon(old, icon, icon.parentElement!, card.matches('.status-active, .is-asking'))
    }

    for (const [id, line] of lines) {
      const old = oldLines.get(id)
      const between = old && shiftOf(old.path, line.path)
      const shift = between && { x: between.x + old.off.x, y: between.y + old.off.y }
      if (!old || !shift) {
        this.showLine(line.svg)
        continue
      }
      if (Math.abs(shift.x) >= 0.5 || Math.abs(shift.y) >= 0.5) {
        moved = true
        motion.move(line.svg, { transform: [`translate(${shift.x}px, ${shift.y}px)`, 'none'] }, move)
      }
      if (old.stroke !== line.stroke) this.draw(line, old)
    }

    // The words on the lines are not in them. They come back when the lines are there.
    if (moved) {
      for (const label of host.querySelectorAll('.rf-edge-label, .rf-loop-label')) motion.move(label, { opacity: [0, 0, 1], offset: [0, 0.7, 1] }, { duration: wait + MOVE.duration })
      this.layer(nodes, lines, sections, changes)
    }
    // React Flow measures a new card before it draws the lines to it.
    const parent = host.querySelector('.react-flow__edges')
    if (parent && nodes.some(({ id }) => !before.has(id))) {
      const late = new MutationObserver((records) => {
        for (const added of records.flatMap((record) => Array.from(record.addedNodes))) {
          if (added instanceof SVGSVGElement && added.querySelector('.react-flow__edge[data-id]')) this.showLine(added, sections.length * 3 - 2)
        }
      })
      late.observe(parent, { childList: true })
      motion.after(() => late.disconnect())
    }
    motion.run()
  }

  /** A new line comes in with its cards. `zIndex` puts it on the frame of its project while that is lifted. */
  private showLine(svg: SVGSVGElement, zIndex?: number): void {
    svg.animate({ opacity: [0, 1], ...(zIndex === undefined ? {} : { zIndex: [zIndex, zIndex] }) }, { duration: 200, delay: ENTER_MS, fill: 'backwards' })
  }

  /** The new color of a line runs from its start to its end, over the old one. */
  private draw(line: Line, old: Line): void {
    const path = line.svg.querySelector<SVGPathElement>('.react-flow__edge-path')
    if (!path) return
    const under = path.cloneNode() as SVGPathElement
    under.removeAttribute('id')
    under.style.stroke = old.stroke
    if (old.marker) under.setAttribute('marker-end', old.marker)
    path.before(under)
    this.motion.after(() => under.remove())
    const length = path.getTotalLength()
    this.motion.move(path, { strokeDasharray: [`0 ${length}`, `${length} 0`] }, DRAW)
    // The arrow is not a part of the dashes, so it waits for the line.
    this.motion.move(path, { markerEnd: ['none', 'none'] }, { duration: DRAW.delay + DRAW.duration * 0.6, fill: 'backwards' })
  }

  /** Projects cross. Each one stays whole, and the one with the change is over the others. */
  private layer(nodes: Array<{ id: string; node: HTMLElement }>, lines: Map<string, Line>, sections: FlowSection[], changes: Map<string, PlanChange>): void {
    const order = [...sections].sort((a, b) => Number(a.plans.some((plan) => changes.has(plan))) - Number(b.plans.some((plan) => changes.has(plan))))
    const levels = new Map(order.flatMap(({ id, plans }, index) => [[id, index * 3] as const, ...plans.map((plan) => [plan, index * 3] as const)]))
    const lift = (item: Element, zIndex: number) => this.motion.move(item, { zIndex: [zIndex, zIndex] }, { duration: LEAVE_MS + MOVE.duration })
    for (const { id, node } of nodes) {
      const frame = levels.get(id)
      const level = frame ?? levels.get(planOf(id))
      if (level !== undefined) lift(node, frame === undefined ? level + 2 : level)
    }
    for (const [id, { svg }] of lines) {
      const level = levels.get(planOf(id))
      if (level !== undefined) lift(svg, level + 1)
    }
  }

  /** A copy of what is gone fades out at its old place. */
  private leave(parent: Element | null, item: Element): void {
    if (!parent) return
    const copy = item.cloneNode(true) as Element
    for (const named of [copy, ...copy.querySelectorAll('*')]) for (const name of ['id', 'data-id', 'data-testid', 'data-changed']) named.removeAttribute(name)
    copy.setAttribute('aria-hidden', 'true')
    copy.setAttribute('inert', '')
    parent.append(copy)
    this.motion.after(() => copy.remove())
    this.motion.move(copy, { opacity: [1, 0] }, { duration: 150 })
  }

  end(): void {
    this.waiting?.()
    this.motion.end()
  }
}
