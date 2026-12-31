/** The parts that General and Detailed share when they show a live change. DOM calls only, over what React draws. */

/** Movement from one place to another. */
export const MOVE = { duration: 300, easing: 'cubic-bezier(0.77, 0, 0.175, 1)' }
/** What moves waits this long for a plan that goes away. */
export const LEAVE_MS = 100
/** The line to the next step. */
export const DRAW = { duration: 260, delay: 80, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }
/** The next step's icon changes when the line reaches it. */
const NEXT_MS = 220
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)'
const HIGHLIGHT_MS = 1400

/** Movements that end together. A new run ends the last one, and nothing stays on the page after it. */
export class Motion {
  private moves: Animation[] = []
  private leftovers: Array<() => void> = []

  move(item: Element, frames: Keyframe[] | PropertyIndexedKeyframes, timing: KeyframeAnimationOptions): void {
    this.moves.push(item.animate(frames, { fill: 'both', easing: EASE_OUT, ...timing }))
  }

  /** Called when the run is over. */
  after(clean: () => void): void {
    this.leftovers.push(clean)
  }

  /** Call when every movement of the run is there. */
  run(): void {
    const { moves } = this
    void Promise.allSettled(moves.map((one) => one.finished)).then(() => {
      if (this.moves === moves) this.end()
    })
  }

  /** Everything stops where it is, until `resume`. */
  pause(): void {
    for (const one of this.moves) {
      if (one.playState !== 'running') continue
      const { currentTime } = one
      one.pause()
      // Without this the pause begins one frame later, and in the fast part a row moves up to 56px in it.
      if (currentTime !== null) one.currentTime = currentTime
    }
  }

  resume(): void {
    for (const one of this.moves) if (one.playState === 'paused') one.play()
  }

  /** Puts everything at its place now. */
  end(): void {
    const { moves, leftovers } = this
    this.moves = []
    this.leftovers = []
    for (const one of moves) one.cancel()
    for (const clean of leftovers) clean()
  }

  /** Fades in what is new, a little above its place first. `transform` is that place. */
  enter(item: Element, delay: number, transform = ''): void {
    this.move(item, { opacity: [0, 1], transform: [`${transform} translateY(-8px)`, transform || 'none'] }, { duration: 200, delay })
  }

  /**
   * Changes one icon into the next. `old` is a copy of the icon that was there. It goes into `host`,
   * an element that is positioned, over the new icon.
   */
  swapIcon(old: OldIcon, icon: SVGElement, host: HTMLElement, next: boolean): void {
    const at = icon.getBoundingClientRect()
    const from = host.getBoundingClientRect()
    // On the canvas everything has its zoom.
    const zoom = from.width / host.offsetWidth || 1
    const { svg, color } = old
    Object.assign(svg.style, {
      position: 'absolute',
      left: `${(at.left - from.left) / zoom - host.clientLeft}px`,
      top: `${(at.top - from.top) / zoom - host.clientTop}px`,
      width: `${at.width / zoom}px`,
      height: `${at.height / zoom}px`,
      color,
      pointerEvents: 'none',
    })
    host.append(svg)
    this.after(() => svg.remove())
    const delay = next ? NEXT_MS : 0
    this.move(svg, { opacity: [1, 0], scale: [1, 0.6] }, { duration: 140, delay })
    this.move(icon, { opacity: [0, 1], scale: [0.6, 1] }, { duration: 220, delay })
  }
}

export type OldIcon = { svg: SVGElement; color: string }

export function copyIcon(icon: SVGElement): OldIcon {
  return { svg: icon.cloneNode(true) as SVGElement, color: getComputedStyle(icon).color }
}

const highlights = new WeakMap<Element, Animation>()

/** Marks what changed for a moment. The styles of `data-changed` draw the mark in `pseudoElement`, and it fades here. */
export function highlight(item: HTMLElement, pseudoElement: '::before' | '::after'): void {
  highlights.get(item)?.cancel()
  item.dataset.changed = ''
  const fade = item.animate({ opacity: [1, 1, 0], offset: [0, 0.4, 1] }, { duration: HIGHLIGHT_MS, easing: 'linear', fill: 'both', pseudoElement })
  highlights.set(item, fade)
  fade.finished.then(
    () => {
      delete item.dataset.changed
      fade.cancel()
    },
    () => undefined,
  )
}
