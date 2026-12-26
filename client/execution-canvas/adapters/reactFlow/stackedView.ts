/** A step's box in the diagram's own units. */
export type StepBox = { id: string; x: number; y: number; width: number; height: number }

/** Free canvas above and below the whole diagram: the floating Plan and Workflow bar, and the corner buttons. */
const WHOLE_MARGIN_Y = 88
/** Where the first step goes when the diagram passes the bottom: just under the floating bar. */
const START_TOP = 64
const MARGIN_X = 24
const MAX_ZOOM = 1.15
const MIN_ZOOM = 0.05
/** Small but still readable. The whole diagram shows first when it fits at this size. */
const SMALLEST_READABLE = 0.6
/** The size for a stack that is too long to show whole. */
const COMFORTABLE = 0.75
/** Parallel steps shrink to fit the width down to here. Wider than that, the sides pass the screen. */
const SMALLEST_WIDE = 0.36

export type StackedViewInput = {
  boxes: StepBox[]
  canvas: { width: number; height: number }
  /** `first` favors a readable size. `whole` always shows every step. */
  framing: 'first' | 'whole'
  /** The step to show when they do not all fit. Without one, the view starts at the top. */
  stepId?: string
  /** Space beside the steps that edges and their labels use. */
  room?: { left: number; right: number }
}

/**
 * The view of stacked steps on an upright phone.
 *
 * A long stack that fits whole is too small to read, so the first view keeps a readable size and
 * shows the part that matters: `stepId` under the floating bar with the steps after it. Near the end
 * it starts earlier, so the last steps fill the screen.
 */
export function stackedView({ boxes, canvas, framing, stepId, room }: StackedViewInput): { x: number; y: number; zoom: number } {
  const left = Math.min(...boxes.map((box) => box.x)) - (room?.left ?? 0)
  const right = Math.max(...boxes.map((box) => box.x + box.width)) + (room?.right ?? 0)
  const top = Math.min(...boxes.map((box) => box.y))
  const bottom = Math.max(...boxes.map((box) => box.y + box.height))
  const spaceX = canvas.width - 2 * MARGIN_X
  const spaceY = canvas.height - 2 * WHOLE_MARGIN_Y

  const widthZoom = spaceX / (right - left)
  const whole = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, widthZoom, spaceY / (bottom - top)))
  const zoom =
    framing === 'whole' || whole >= SMALLEST_READABLE
      ? whole
      : Math.max(whole, Math.min(COMFORTABLE, Math.max(SMALLEST_WIDE, widthZoom)))

  const step = boxes.find((box) => box.id === stepId)
  let centerX = (left + right) / 2
  if (step && zoom > widthZoom) {
    const half = spaceX / zoom / 2
    centerX = Math.min(right - half, Math.max(left + half, step.x + step.width / 2))
  }
  const x = canvas.width / 2 - centerX * zoom

  if ((bottom - top) * zoom <= spaceY + 0.5) {
    return { x, y: canvas.height / 2 - ((top + bottom) / 2) * zoom, zoom }
  }
  const visible = (canvas.height - START_TOP - WHOLE_MARGIN_Y) / zoom
  const rows = rowTops(boxes)
  const stepRow = step ? Math.max(...rows.filter((row) => row <= step.y)) : top
  const start = rows.find((row) => row >= stepRow || bottom - row <= visible) ?? stepRow
  return { x, y: START_TOP - start * zoom, zoom }
}

/** The top of each row of steps, from the first down. Steps side by side share a row. */
function rowTops(boxes: StepBox[]): number[] {
  const tops: number[] = []
  let rowBottom = -Infinity
  for (const box of boxes.slice().sort((a, b) => a.y - b.y)) {
    if (box.y >= rowBottom) tops.push(box.y)
    rowBottom = Math.max(rowBottom, box.y + box.height)
  }
  return tops
}

/** The step the first view shows: the running one, or where a started run goes on. */
export function stepToShow(steps: ReadonlyArray<{ id: string; status: string }>): string | undefined {
  const running = steps.find((step) => step.status === 'active')
  if (running) return running.id
  if (!steps.some((step) => step.status !== 'pending')) return undefined
  return steps.find((step) => step.status !== 'done')?.id
}
