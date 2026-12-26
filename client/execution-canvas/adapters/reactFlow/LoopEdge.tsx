import { BaseEdge, EdgeLabelRenderer, useStore, type Edge, type EdgeProps } from '@xyflow/react'
import { downLoop } from './downEdges.ts'

export type LoopEdgeData = {
  label?: string
  /** The steps run from top to bottom, so the loop goes around the side of the card. */
  down?: boolean
}

export type LoopEdgeType = Edge<LoopEdgeData, 'loop'>

type LoopEdgeProps = EdgeProps<LoopEdgeType>

/**
 * Built-in React Flow paths collapse when a node connects to itself.
 * This arc leaves the right handle, clears the top of the node, and
 * returns to the left handle. When the steps are stacked it leaves the
 * bottom handle, passes the left side, and returns to the top handle.
 */
export function LoopEdge({ source, sourceX, sourceY, targetX, targetY, markerEnd, style, data }: LoopEdgeProps) {
  const width = useStore((state) => state.nodeLookup.get(source)?.measured.width ?? 0)
  const loop = data?.down
    ? downLoop({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, width)
    : rightLoop(sourceX, sourceY, targetX, targetY)

  return (
    <>
      <BaseEdge path={loop.path} markerEnd={markerEnd} style={style} />
      {data?.label ? (
        <EdgeLabelRenderer>
          <div
            className="rf-loop-label nodrag nopan"
            style={{
              transform: `translate(${data.down ? '-100%, -50%' : '-50%, -100%'}) translate(${loop.labelX}px, ${loop.labelY}px)`,
            }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  )
}

function rightLoop(sourceX: number, sourceY: number, targetX: number, targetY: number) {
  const lift = 96
  const out = 36
  const topY = Math.min(sourceY, targetY) - lift
  const labelX = (sourceX + targetX) / 2
  const path = [
    `M ${sourceX} ${sourceY}`,
    `C ${sourceX + out} ${sourceY}, ${sourceX + out} ${topY}, ${labelX} ${topY}`,
    `C ${targetX - out} ${topY}, ${targetX - out} ${targetY}, ${targetX} ${targetY}`,
  ].join(' ')
  return { path, labelX, labelY: topY }
}
