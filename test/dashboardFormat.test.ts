import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  dashboardStatusLine,
  durationPhrase,
  chosenProjects,
  emptyPlansText,
  projectChoices,
  projectsText,
  withProjectKey,
  formatDuration,
  listPlans,
  outcomeLabel,
  phasesText,
  planPlace,
  planReader,
  planSummary,
  questionsText,
  rangeText,
  ringFraction,
  safeHttpUrl,
  statusLabel,
  summaryFacts,
  usedAgo,
  type DashboardFilter,
} from '../src/dashboardFormat.ts'
import { progressRing } from '../src/dashboardRows.ts'
import type { PlanRecord } from '../src/processRecord.ts'

test('duration labels stay short', () => {
  assert.equal(formatDuration(0), '0s')
  assert.equal(formatDuration(59_500), '1m')
  assert.equal(formatDuration(3_600_000), '1h 0m')
  assert.equal(formatDuration(50 * 3_600_000), '2d 2h')
})

test('open links stay on http', () => {
  assert.equal(safeHttpUrl('https://plans.example/plans/a'), 'https://plans.example/plans/a')
  assert.equal(safeHttpUrl('javascript:alert(1)'), '')
  assert.equal(safeHttpUrl(''), '')
})

test('the status line names the period and its window', () => {
  const from = new Date(2026, 10, 15, 0, 0).getTime()
  const to = new Date(2026, 10, 15, 21, 24).getTime()
  const line = dashboardStatusLine({ label: 'Today', from, to })
  assert.match(line, /^Today · /)
  // One day is written once.
  assert.equal(line.match(/Nov 15/g)?.length, 1)
  assert.equal(dashboardStatusLine({ label: 'Today', from: 0, to: 0 }), 'Today')
  const week = rangeText(new Date(2026, 10, 9).getTime(), to)
  assert.match(week, /^Nov 9 – Nov 15, /)
})

test('the list puts waiting plans first, then working, idle, and finished ones, newest use first', () => {
  const now = 1_000_000_000_000
  const row = (id: string, minutesAgo: number, extra: Partial<PlanRecord> = {}) =>
    ({ id, status: 'running', startedAt: 0, heartbeatAt: now - minutesAgo * 60_000, endedAt: null, ...extra }) as PlanRecord
  const plans = [
    row('done', 1, { status: 'executed', endedAt: now - 60_000 }),
    row('idle-old', 90),
    row('stopped', 1, { status: 'interrupted', endedAt: now - 120_000, pendingCount: 2 }),
    row('working', 500, { agentConnected: true }),
    row('asks-old', 300, { interactionTotal: 1 }),
    row('idle-new', 5),
    row('asks-new', 2, { pendingCount: 1 }),
  ]
  const ids = (filter: DashboardFilter) => listPlans(plans, filter, planReader(now)).map((plan) => plan.id)
  assert.deepEqual(ids('all'), ['asks-new', 'asks-old', 'working', 'idle-new', 'idle-old', 'done', 'stopped'])
  assert.deepEqual(ids('waiting'), ['asks-new', 'asks-old'])
  assert.deepEqual(ids('active'), ['working'])
  assert.deepEqual(ids('finished'), ['done', 'stopped'])
})

test('an open plan reads Active only while an agent is connected', () => {
  assert.equal(statusLabel({ status: 'running', agentConnected: true }), 'Active')
  assert.equal(statusLabel({ status: 'running', agentConnected: false }), 'Idle')
  assert.equal(statusLabel({ status: 'running' }), 'Idle')
  assert.equal(statusLabel({ status: 'executed', agentConnected: true }), 'Executed')
  assert.equal(statusLabel({ status: 'interrupted' }), 'Interrupted')
})

test('a plan row names its folder, file, phases, questions, verdict, and time', () => {
  assert.deepEqual(planPlace({ directory: '/work/api', planPath: '/work/api/plans/rate.plan.md' }), { folder: 'api', file: 'plans/rate.plan.md' })
  assert.deepEqual(planPlace({ directory: '/work/api/', planPath: '/elsewhere/rate.plan.md' }), { folder: 'api', file: '/elsewhere/rate.plan.md' })
  assert.deepEqual(planPlace({ directory: 'C:\\work\\api', planPath: 'C:\\work\\api\\rate.plan.md' }), { folder: 'api', file: 'rate.plan.md' })
  // A hosted plan has no file.
  assert.deepEqual(planPlace({ directory: '/plans/plan1234/', planPath: '' }), { folder: '', file: '' })
  assert.equal(phasesText({ phaseDone: 2, phaseTotal: 9 }), '2 of 9 phases')
  assert.equal(phasesText({ phaseDone: 0, phaseTotal: 6 }), '0 of 6 phases')
  assert.equal(phasesText({}), 'No phases')
  assert.equal(outcomeLabel('approve'), 'Approved')
  assert.equal(outcomeLabel('deny'), 'Denied')
  assert.equal(outcomeLabel('iterate'), 'Iterate requested')
  assert.equal(outcomeLabel(null), '')
  assert.equal(questionsText(1), '1 question')
  assert.equal(questionsText(3), '3 questions')
  assert.equal(durationPhrase('running', '52m'), 'Open for 52m')
  assert.equal(durationPhrase('executed', '3h 12m'), 'Ran for 3h 12m')
  assert.equal(durationPhrase('interrupted', '48m'), 'Stopped after 48m')
  const now = 1_000_000_000_000
  assert.equal(usedAgo(now - 20_000, now), 'Now')
  assert.equal(usedAgo(now - 5 * 60_000, now), '5m')
  assert.equal(usedAgo(now - 2 * 3_600_000, now), '2h')
  assert.equal(usedAgo(now - 30 * 3_600_000, now), '1d')
})

test('an empty list names the filter', () => {
  assert.equal(emptyPlansText('all'), 'No plans yet.')
  assert.equal(emptyPlansText('waiting'), 'No plans are waiting on you.')
  assert.equal(emptyPlansText('active'), 'No agent is working on a plan.')
  assert.equal(emptyPlansText('finished'), 'No plans finished in the last 30 days.')
  assert.equal(emptyPlansText('all', 'week'), 'No plans used this week.')
  assert.equal(emptyPlansText('waiting', 'day'), 'No plans used today are waiting on you.')
  assert.equal(emptyPlansText('finished', 'month'), 'No plans finished this month.')
  assert.equal(emptyPlansText('all', 'week', ['Garden']), 'No plans used this week in “Garden”.')
  assert.equal(emptyPlansText('waiting', 'all', ['Garden', 'Maps']), 'No plans are waiting on you in these projects.')
})

test('the ring fills with the finished phases and changes shape when a run is over', () => {
  assert.equal(ringFraction({ phaseDone: 2, phaseTotal: 8 }), 0.25)
  // A plan without phases shows its overall progress.
  assert.equal(ringFraction({ phaseTotal: 0, completionRatio: 50 }), 0.5)
  const empty = progressRing('idle', 0, 0)
  assert.equal(empty.match(/<circle/g)?.length, 1)
  assert.match(progressRing('idle', 0, 0.25), /dash-ring-idle.*stroke-dasharray="14\.1 56\.5"/)
  assert.match(progressRing('idle', 1, 0.25), /dash-ring-on/)
  assert.doesNotMatch(progressRing('idle', 0, 1), /stroke-dasharray/)
  assert.match(progressRing('active', 0, 0), /dash-ring-dot/)
  assert.match(progressRing('executed', 0, 1), /dash-ring-done/)
  assert.match(progressRing('interrupted', 0, 0), /dash-ring-stopped/)
})

test('an open row sums up its plan and leaves out what the plan does not have', () => {
  const words = { agentSeen: '2h ago', verdict: '', started: 'Dec 19, 8:14 AM', duration: 'Open for 5d 3h' }
  assert.deepEqual(planSummary({ status: 'running', interactionTotal: 1 }, { ...words, version: 'version 2' }), {
    lines: ['No agent connected, last seen 2h ago', 'Started Dec 19, 8:14 AM · Version 2 · 0 of 1 answered'],
    place: '',
  })
  const local = planSummary(
    { status: 'executed', mode: 'review', filesModified: 4, git: { isRepo: true, branch: 'main' } },
    { ...words, verdict: 'Approved', duration: 'Ran for 2h 5m', folder: 'api', file: 'plans/rate.plan.md' },
  )
  assert.deepEqual(local.lines, ['Approved · Ran for 2h 5m', 'Started Dec 19, 8:14 AM · Review mode · 4 files changed'])
  assert.equal(local.place, 'api · main · plans/rate.plan.md')
  const live = planSummary({ status: 'running', agentConnected: true, executionActive: true, executionStep: 'Alerts' }, words)
  assert.deepEqual(live.lines.slice(0, 2), ['Working on: Alerts', 'Agent connected now'])
  assert.equal(planSummary({ status: 'running' }, { ...words, agentSeen: '' }).lines[0], 'No agent connected')
})

test('the activity numbers leave out files and folders on the hosted app', () => {
  const summary = { plans: 5, started: 2, phaseDone: 9, phaseTotal: 24, active: 1, running: 12, questions: 4, filesModified: 7, folders: 2 }
  const hosted = Object.fromEntries(summaryFacts(summary, '4h 5m', false))
  assert.deepEqual([hosted['Plans used'], hosted['Work time'], hosted['Phases done'], hosted['Agents connected']], ['5', '4h 5m', '9 of 24', '1 of 12'])
  assert.equal(hosted['Files modified'], undefined)
  assert.equal(Object.fromEntries(summaryFacts(summary, '4h 5m', true))['Files modified'], '7')
})

test('the filter offers the projects with a listed plan and those the person made', () => {
  const plans = [{ project: 'trail guide' }, { project: 'Garden' }, { project: null }]
  const projects = [{ name: 'Trail guide', created: false }, { name: 'Empty', created: true }, { name: 'Long ago', created: false }]
  const choices = projectChoices(plans, projects)
  assert.deepEqual(choices.map((choice) => choice.name), ['Empty', 'Garden', 'Trail guide', 'No project'])
  assert.deepEqual(chosenProjects(['trail guide', 'gone', ''], choices), ['trail guide', ''])
  // With one project there is nothing to choose, so an old choice cannot hide a plan.
  assert.deepEqual(projectChoices([{ project: 'Garden' }]), [])
  assert.deepEqual(chosenProjects(['garden'], []), [])
  assert.deepEqual([projectsText(['Garden']), projectsText(['Garden', 'Maps'])], ['Garden', '2 projects'])
})

test('a renamed project stays chosen, and a removed one leaves its plans in sight', () => {
  assert.deepEqual(withProjectKey(['garden', 'maps'], 'Garden', 'Yard'), ['yard', 'maps'])
  assert.deepEqual(withProjectKey(['garden', 'maps'], 'Garden', 'Maps'), ['maps'])
  assert.deepEqual(withProjectKey(['garden'], 'Garden', null), [''])
})
