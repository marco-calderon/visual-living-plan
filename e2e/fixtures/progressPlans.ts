import type { PlanStep, PlanStepLink, ProgressPayload, ProgressPlan } from '../../src/planSteps'

const HOUR = 3_600_000

type StepRow = [label: string, detail: string, status: PlanStep['status'] | 'asks']

/** Links each step to the next, unless the plan gives its own. */
export function progressPlan(
  id: string,
  title: string,
  project: string | null,
  ago: number,
  rows: StepRow[],
  extra: Partial<ProgressPlan> & { links?: Array<[number, number, string?]> } = {},
): ProgressPlan {
  const now = Date.now()
  const { links, ...fields } = extra
  const nodes = rows.map(([label, detail, status], index): PlanStep => ({
    id: `s${index}`,
    label,
    detail,
    status: status === 'asks' ? 'pending' : status,
    ref: `s${index}`,
    ...(status === 'asks' ? { asks: true as const } : {}),
  }))
  const pairs = links ?? rows.slice(1).map((_, index): [number, number, string?] => [index, index + 1])
  const asking = rows.filter(([, , status]) => status === 'asks').length
  return {
    id,
    title,
    project,
    status: 'running',
    mode: 'watch',
    url: `http://127.0.0.1/plans/${id}/`,
    directory: `/plans/${id}/`,
    startedAt: now - ago - 24 * HOUR,
    heartbeatAt: now - ago,
    agentSeenAt: now - ago,
    endedAt: null,
    durationMs: ago,
    pendingCount: asking,
    phaseTotal: rows.length,
    phaseDone: rows.filter(([, , status]) => status === 'done').length,
    interactionTotal: 0,
    interactionDone: 0,
    completionRatio: 0,
    completionState: 'in_progress',
    steps: { nodes, links: pairs.map(([from, to, label]): PlanStepLink => ({ from: `s${from}`, to: `s${to}`, ...(label ? { label } : {}) })) },
    ...fields,
  } as ProgressPlan
}

/** Four projects with a plan in every state. */
export function progressPayload(): ProgressPayload {
  return {
    measuring: 0,
    plans: [
      progressPlan('pantry', 'Move the pantry list to tags', 'Recipe box', 5 * 60_000, [
        ['Audit the tags in use', 'Phase', 'done'],
        ['Choose the tag names', 'Choice', 'asks'],
        ['Migrate old recipes', 'Phase', 'pending'],
        ['Update the search', 'Phase', 'pending'],
        ['Release to everyone', 'Phase', 'pending'],
      ], { links: [[0, 1], [1, 2], [1, 3], [2, 4], [3, 4]] }),
      progressPlan('photos', 'Import recipes from photos', 'Recipe box', 3 * HOUR, [
        ['Collect sample photos', 'Phase', 'done'],
        ['Read text from a photo', 'Phase', 'done'],
        ['Check the ingredients', 'Phase', 'pending'],
        ['Approve the wording', 'Phase', 'pending'],
        ['Save as a recipe', 'Phase', 'pending'],
      ], { links: [[0, 1], [1, 2], [2, 3], [3, 4], [2, 1, 'unclear photo']] }),
      progressPlan('trail', 'Trail map offline mode', 'Trail guide', 0, [
        ['Pick the map tiles', 'Phase', 'done'],
        ['Approve the storage limit', 'Approval', 'done'],
        ['Build the download manager', 'Writing the retry logic', 'active'],
        ['Sync on Wi-Fi only', 'Phase', 'pending'],
        ['Test on a real trail', 'Phase', 'pending'],
        ['Write the help page', 'Phase', 'pending'],
        ['Release', 'Phase', 'pending'],
      ], { agentConnected: true }),
      progressPlan('podcast', 'Podcast notes template', 'Trail guide', 24 * HOUR, [
        ['Draft the template', 'Phase', 'done'],
        ['Review with the hosts', 'Approval', 'done'],
        ['Publish', 'Phase', 'done'],
      ], { status: 'executed', endedAt: Date.now() - 24 * HOUR }),
      progressPlan('watering', 'Watering schedule', 'Community garden', 0, [
        ['Measure each bed', 'Phase', 'done'],
        ['Compare timer models', 'Phase', 'done'],
        ['Set the summer hours', 'Phase', 'done'],
        ['Print the rota', 'Making the PDF', 'active'],
        ['Share with volunteers', 'Phase', 'pending'],
      ], { agentConnected: true, links: [[0, 1], [1, 2], [2, 3], [3, 4], [3, 3, 'retry']] }),
      progressPlan('compost', 'Compost bay repair', 'Community garden', 48 * HOUR, [
        ['Inspect the boards', 'Phase', 'done'],
        ['Buy new timber', 'Phase', 'failed'],
        ['Rebuild the bay', 'Phase', 'pending'],
        ['Refill', 'Phase', 'pending'],
      ], { status: 'interrupted', endedAt: Date.now() - 48 * HOUR }),
      progressPlan('party', 'Plan the closing party', null, HOUR, [
        ['Pick a date', 'Phase', 'done'],
        ['Book the hall', 'Phase', 'pending'],
        ['Send the invitations', 'Phase', 'pending'],
        ['Buy the food', 'Phase', 'pending'],
      ]),
      progressPlan('notes', 'Loose notes', null, 2 * HOUR, []),
    ],
  }
}
