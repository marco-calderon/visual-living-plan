import type { PlanGroup } from '../../src/dashboardFormat.ts'
import { NO_STEPS, type ProgressPlan } from '../../src/planSteps.ts'
import { layoutDiagram, type Diagram } from './diagramLayout.ts'

export type Box = { x: number; y: number; width: number; height: number }

export type BoardPlan = { plan: ProgressPlan; diagram: Diagram; x: number; y: number }

export type BoardFrame = Box & { key: string; name: string; plans: BoardPlan[] }

export type Board = { width: number; height: number; frames: BoardFrame[] }

const FRAME_PADDING = 28
const FRAME_HEAD = 84
const FRAME_GAP = 40
const FRAME_LEAST_WIDTH = 440
/** A plan's name line, over its diagram. */
export const PLAN_HEAD = 40
const PLAN_GAP = 36

/** One frame for each project. A new frame goes under the shortest column. */
export function layoutBoard(groups: PlanGroup<ProgressPlan>[], columns: number): Board {
  const heights = Array.from({ length: Math.min(columns, Math.max(1, groups.length)) }, () => 0)
  const widths = heights.map(() => 0)
  const placed = groups.map((group) => {
    let y = FRAME_HEAD
    let width = FRAME_LEAST_WIDTH
    const plans = group.plans.map((plan): BoardPlan => {
      const diagram = layoutDiagram(plan.steps ?? NO_STEPS)
      const at = { plan, diagram, x: FRAME_PADDING, y }
      y += PLAN_HEAD + diagram.height + PLAN_GAP
      width = Math.max(width, diagram.width + FRAME_PADDING * 2)
      return at
    })
    const column = heights.indexOf(Math.min(...heights))
    const top = heights[column]!
    const height = y - PLAN_GAP + FRAME_PADDING
    heights[column] = top + height + FRAME_GAP
    widths[column] = Math.max(widths[column]!, width)
    return { column, frame: { key: group.key, name: group.name, x: 0, y: top, width, height, plans } }
  })
  const frames = placed.map(({ column, frame }) => {
    const x = widths.slice(0, column).reduce((sum, width) => sum + width + FRAME_GAP, 0)
    return { ...frame, x, plans: frame.plans.map((at) => ({ ...at, x: x + at.x, y: frame.y + at.y })) }
  })
  return {
    frames,
    width: widths.reduce((sum, width) => sum + width, 0) + FRAME_GAP * (widths.length - 1),
    height: Math.max(0, Math.max(...heights) - FRAME_GAP),
  }
}

export type View = { x: number; y: number; zoom: number }
export type Size = { width: number; height: number }

/** What stays free around the content: the toggle and the projects are over the top, the zoom buttons over the bottom. */
export const MARGIN = { side: 16, top: 112, bottom: 80 }

export const MOST_ZOOM = 1.6

/** The zoom that shows a box whole. */
function zoomFor(box: Size, stage: Size): number {
  return Math.min((stage.width - MARGIN.side * 2) / box.width, (stage.height - MARGIN.top - MARGIN.bottom) / box.height)
}

/** The furthest out the canvas goes: everything is in view, and there is nothing more to find. */
export function leastZoom(board: Size, stage: Size): number {
  return Math.max(0.02, Math.min(1, zoomFor(board, stage)))
}

/**
 * The canvas ends where its content ends. An edge of the content comes no further into the window
 * than the margin, and content smaller than the window does not move.
 */
export function holdView(view: View, board: Size, stage: Size): View {
  const width = board.width * view.zoom
  const height = board.height * view.zoom
  const x =
    width <= stage.width - MARGIN.side * 2
      ? (stage.width - width) / 2
      : Math.min(MARGIN.side, Math.max(stage.width - MARGIN.side - width, view.x))
  const y =
    height <= stage.height - MARGIN.top - MARGIN.bottom
      ? MARGIN.top
      : Math.min(MARGIN.top, Math.max(stage.height - MARGIN.bottom - height, view.y))
  return { x, y, zoom: view.zoom }
}

const MOST_COLUMNS = 6

/** Two columns, or more when that shows everything larger. */
export function widestBoard(groups: PlanGroup<ProgressPlan>[], stage: Size): Board {
  let best = layoutBoard(groups, 2)
  for (let columns = 3; columns <= Math.min(MOST_COLUMNS, groups.length); columns += 1) {
    const board = layoutBoard(groups, columns)
    if (zoomFor(board, stage) > zoomFor(best, stage)) best = board
  }
  return best
}

/** The view that shows a box, no smaller than `least`, with its top left corner in sight. */
export function viewOf(box: Box, board: Size, stage: Size, least = 0): View {
  const zoom = Math.min(1.1, Math.max(least, leastZoom(board, stage), zoomFor(box, stage)))
  const x = Math.max(MARGIN.side, (stage.width - box.width * zoom) / 2) - box.x * zoom
  return holdView({ x, y: MARGIN.top - box.y * zoom, zoom }, board, stage)
}

/** Zoom by a factor around the middle of the window. */
export function zoomBy(view: View, factor: number, board: Size, stage: Size): View {
  const zoom = Math.min(MOST_ZOOM, Math.max(leastZoom(board, stage), view.zoom * factor))
  const middle = { x: stage.width / 2, y: stage.height / 2 }
  return holdView(
    { x: middle.x - ((middle.x - view.x) * zoom) / view.zoom, y: middle.y - ((middle.y - view.y) * zoom) / view.zoom, zoom },
    board,
    stage,
  )
}
