/**
 * React Flow moves a canvas with the finger and stops it dead when the finger lifts. The browser scrolls
 * everything else on, slower and slower. This does the same for a canvas, at the rate iOS uses.
 */

export type Place = { x: number; y: number }

type Canvas = {
  /** Where the canvas is now, in pixels of the window. */
  read(): Place
  /** Moves the canvas, and says where it came to rest: at an edge that is not the place asked for. */
  move(to: Place): Place
}

type Sample = Place & { time: number }

/** The part of the speed that is left after each millisecond, as in a native scroll on iOS. */
const KEPT = 0.998
/** The speed at the end of a swipe comes from its last moments, in milliseconds. */
const RECENT = 80
/** A finger that rested this long before it left does not throw the canvas. */
const RESTED = 60
/** In pixels per millisecond: below the first a swipe only places the canvas, and below the second it stands still. */
const LEAST_START = 0.15
const LEAST = 0.02
/** A tap can slip this far, in pixels. */
const SLIP = 10
const MOST = 5

/** The speed of the finger as it leaves, in pixels per millisecond. */
export function swipeSpeed(samples: Sample[], end: number): Place {
  const still = { x: 0, y: 0 }
  const last = samples.at(-1)
  if (!last || end - last.time > RESTED) return still
  if (samples.every((sample) => Math.hypot(last.x - sample.x, last.y - sample.y) <= SLIP)) return still
  const first = samples.find((sample) => last.time - sample.time <= RECENT)!
  const time = last.time - first.time
  if (time <= 0) return still
  const speed = { x: (last.x - first.x) / time, y: (last.y - first.y) / time }
  const size = Math.hypot(speed.x, speed.y)
  if (size < LEAST_START) return still
  const part = Math.min(1, MOST / size)
  return { x: speed.x * part, y: speed.y * part }
}

/** How far the canvas goes in `time` milliseconds, and the speed it has left. */
export function glide(speed: Place, time: number): { by: Place; speed: Place } {
  const kept = KEPT ** time
  const reach = (1 - kept) / -Math.log(KEPT)
  return { by: { x: speed.x * reach, y: speed.y * reach }, speed: { x: speed.x * kept, y: speed.y * kept } }
}

/** React Flow moves only for a press here. The buttons and the map are outside its renderer, and links carry `nopan`. */
function onCanvas({ target }: Event): boolean {
  return target instanceof Element && target.closest('.react-flow__renderer') !== null && target.closest('.nopan') === null
}

/**
 * Makes the canvas in `host` glide on after a swipe with one finger. A press stops it, and does no more than that.
 * It also runs with reduced motion set, as a native scroll does: the person makes this movement.
 */
export function glideAfterSwipe(host: HTMLElement, canvas: Canvas): { stop(): void; remove(): void } {
  const off = new AbortController()
  let frame = 0
  let samples: Sample[] = []
  let swiping = false
  /** The press that is down stopped the canvas, so its click opens nothing. */
  let caught = false

  function stop() {
    cancelAnimationFrame(frame)
    frame = 0
  }

  function start(speed: Place, time: number) {
    let at: Place | undefined
    const step = (now: number) => {
      // The last movement of the finger is on the page only now.
      at ??= canvas.read()
      const next = glide(speed, Math.max(0, now - time))
      time = Math.max(time, now)
      const to = { x: at.x + next.by.x, y: at.y + next.by.y }
      at = canvas.move(to)
      speed = {
        x: Math.abs(at.x - to.x) > 0.5 ? 0 : next.speed.x,
        y: Math.abs(at.y - to.y) > 0.5 ? 0 : next.speed.y,
      }
      frame = Math.hypot(speed.x, speed.y) < LEAST ? 0 : requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
  }

  function sample(event: TouchEvent) {
    const touch = event.touches[0]!
    samples.push({ x: touch.clientX, y: touch.clientY, time: event.timeStamp })
    if (samples.length > 20) samples.shift()
  }

  // React Flow stops these events at its own layers, so they are read on their way down.
  const listen = { capture: true, passive: true, signal: off.signal }
  host.addEventListener(
    'pointerdown',
    (event) => {
      caught = frame !== 0 && event.target instanceof Element && event.target.closest('.react-flow__renderer') !== null
      stop()
    },
    listen,
  )
  host.addEventListener('wheel', stop, listen)
  host.addEventListener(
    'touchstart',
    (event) => {
      stop()
      samples = []
      // A second finger makes it a pinch until all of them have left.
      swiping = event.touches.length === 1 && onCanvas(event)
      if (swiping) sample(event)
    },
    listen,
  )
  host.addEventListener(
    'touchmove',
    (event) => {
      if (swiping) sample(event)
    },
    listen,
  )
  host.addEventListener(
    'touchend',
    (event) => {
      if (!swiping) return
      swiping = false
      const speed = swipeSpeed(samples, event.timeStamp)
      if (speed.x !== 0 || speed.y !== 0) start(speed, event.timeStamp)
    },
    listen,
  )
  host.addEventListener('touchcancel', () => (swiping = false), listen)
  host.addEventListener(
    'click',
    (event) => {
      // A click without a pointer is a key.
      if (!caught || event.detail === 0) return
      caught = false
      event.preventDefault()
      event.stopPropagation()
    },
    { capture: true, signal: off.signal },
  )

  return {
    stop,
    remove() {
      stop()
      off.abort()
    },
  }
}
