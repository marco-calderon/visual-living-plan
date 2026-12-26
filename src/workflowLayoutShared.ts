export type WorkflowLayoutNode = {
  id: string
  label: string
  detail?: string
  planRef?: string
  planLabel?: string
  x?: number
  y?: number
}

export type WorkflowLayoutEdge = {
  from: string
  to: string
}

/** `right` reads from left to right. `down` stacks the steps for a phone held upright. */
export type WorkflowDirection = 'right' | 'down'

export type WorkflowNodeSize = {
  width: number
  height: number
}

/**
 * Cards are at most 240px wide. Layer spacing is the horizontal gutter between
 * ranks. The edge router needs that gutter wider than a smooth-step corner, and
 * wide enough that fan-in rails can sit side by side.
 */
const CARD_WIDTH = 240

export function estimateWorkflowNodeSize(node: {
  label: string
  detail?: string
  planRef?: string
  planLabel?: string
}): WorkflowNodeSize {
  const labelLines = Math.max(1, Math.ceil(node.label.length / 22))
  const detailLines = node.detail ? Math.max(1, Math.ceil(node.detail.length / 28)) : 0
  const reference = node.planLabel ?? node.planRef
  const referenceLines = reference ? Math.max(1, Math.ceil(`Plan · ${reference}`.length / 28)) : 0
  let height = 28
  height += 20
  height += labelLines * 22
  if (detailLines > 0) height += 8 + detailLines * 20
  if (referenceLines > 0) height += 10 + referenceLines * 16
  return { width: CARD_WIDTH, height }
}

export const WORKFLOW_ELK_OPTIONS: Record<string, string> = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.padding': '[top=0,left=0,bottom=0,right=0]',
  'elk.spacing.nodeNode': '48',
  'elk.layered.spacing.nodeNodeBetweenLayers': '120',
  'elk.layered.spacing.edgeNodeBetweenLayers': '24',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
}

/**
 * Stacked steps sit closer side by side, because an upright phone has little width. The gap between
 * layers still leaves room for an edge label, and lets the first view put a step under the floating
 * Plan and Workflow bar without the step before it showing behind the bar.
 */
const WORKFLOW_ELK_OPTIONS_DOWN: Record<string, string> = {
  ...WORKFLOW_ELK_OPTIONS,
  'elk.direction': 'DOWN',
  'elk.spacing.nodeNode': '36',
  'elk.layered.spacing.nodeNodeBetweenLayers': '80',
}

export function workflowElkOptions(direction: WorkflowDirection): Record<string, string> {
  return direction === 'down' ? WORKFLOW_ELK_OPTIONS_DOWN : WORKFLOW_ELK_OPTIONS
}

export function roundLayout(value: number): number {
  return Math.round(value * 100) / 100
}
