import { createContext, memo, useContext } from 'react'
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import type { ExecutionNodeStatus } from '../../../../src/execution.ts'
import { planRefHash } from '../../../../src/planRefNavigation.ts'
import { StatusIcon, statusLabel } from './StatusIcon.tsx'

export type ExecutionStepNodeData = {
  label: string
  detail?: string
  status: ExecutionNodeStatus
  planRef?: string
  planLabel?: string
  /** The step's address, on a page that is not the plan's own. The label is then a real link. */
  href?: string
  /** The step waits for the person's answer. */
  asks?: boolean
}

export type ExecutionStepNodeType = Node<ExecutionStepNodeData, 'executionStep'>

export const PlanRefContext = createContext<(planRef: string) => void>(() => {})

const ports: Array<{
  id: string
  type: 'source' | 'target'
  position: Position
}> = [
  { id: 'in-left', type: 'target', position: Position.Left },
  { id: 'out-right', type: 'source', position: Position.Right },
  { id: 'in-top', type: 'target', position: Position.Top },
  { id: 'out-top', type: 'source', position: Position.Top },
  { id: 'out-bottom', type: 'source', position: Position.Bottom },
  { id: 'in-bottom', type: 'target', position: Position.Bottom },
  { id: 'out-left', type: 'source', position: Position.Left },
  { id: 'in-right', type: 'target', position: Position.Right },
]

function ExecutionStepNodeComponent({ data }: NodeProps<ExecutionStepNodeType>) {
  const openPlanRef = useContext(PlanRefContext)
  const planReference = data.planLabel ?? data.planRef
  const status = data.asks ? 'Waiting for you' : statusLabel(data.status)

  return (
    <div className={`rf-step status-${data.status}${data.asks ? ' is-asking' : ''}${data.planRef ? ' is-linked' : ''}`}>
      {ports.map((port) => (
        <Handle
          key={port.id}
          id={port.id}
          type={port.type}
          position={port.position}
          className="rf-handle"
        />
      ))}
      <span
        className="rf-step-status"
        role="img"
        aria-label={status}
        title={status}
      >
        <StatusIcon status={data.asks ? 'asks' : data.status} />
      </span>
      {data.href ? (
        <a className="rf-step-label" href={data.href} draggable={false}>
          {data.label}
        </a>
      ) : data.planRef ? (
        <a
          className="rf-step-label"
          href={planRefHash(data.planRef)}
          draggable={false}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
          }}
        >
          {data.label}
        </a>
      ) : (
        <div className="rf-step-label">{data.label}</div>
      )}
      {data.detail ? <div className="rf-step-detail">{data.detail}</div> : null}
      {data.planRef && planReference && !data.href ? (
        <button
          type="button"
          className="rf-step-ref"
          onClick={(event) => {
            event.stopPropagation()
            openPlanRef(data.planRef ?? '')
          }}
        >
          Plan · {planReference}
        </button>
      ) : null}
    </div>
  )
}

export const ExecutionStepNode = memo(ExecutionStepNodeComponent)
