import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  dashboardStatusLine,
  durationPhrase,
  emptyPlansText,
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
} from '../src/dashboardFormat.ts'
import { phaseBar, progressRing } from '../src/dashboardRows.ts'
import type { PlanRecord } from '../src/processRecord.ts'
import { renderDashboardPage } from '../src/dashboardPage.ts'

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
  const ids = (filter: string) => listPlans(plans, filter, planReader(now)).map((plan) => plan.id)
  assert.deepEqual(ids('all'), ['asks-new', 'asks-old', 'working', 'idle-new', 'idle-old', 'done', 'stopped'])
  assert.deepEqual(ids('waiting'), ['asks-new', 'asks-old'])
  assert.deepEqual(ids('active'), ['working'])
  // A plan that waits on the person is still idle while no agent is connected.
  assert.deepEqual(ids('idle'), ['asks-new', 'asks-old', 'idle-new', 'idle-old'])
  assert.deepEqual(ids('finished'), ['done', 'stopped'])
  assert.deepEqual(ids('executed'), ['done'])
  assert.deepEqual(ids('interrupted'), ['stopped'])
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

test('an empty list names the filter, and the period only for plans that finished in it', () => {
  assert.equal(emptyPlansText('all', 'day'), 'No plans today.')
  assert.equal(emptyPlansText('waiting', 'day'), 'No plans are waiting on you.')
  assert.equal(emptyPlansText('idle', 'week'), 'No idle plans.')
  assert.equal(emptyPlansText('finished', 'week'), 'No finished plans this week.')
  assert.equal(emptyPlansText('interrupted', 'month'), 'No interrupted plans this month.')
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
  const words = { phases: '2 of 9 phases', asking: 0, agentSeen: '2h ago', verdict: '', started: 'Dec 19, 8:14 AM', duration: 'Open for 5d 3h' }
  assert.deepEqual(planSummary({ status: 'running', interactionTotal: 1 }, { ...words, asking: 1, version: 'version 2' }), {
    phases: '2 of 9 phases',
    answers: '0 of 1 answered',
    lines: ['No agent connected, last seen 2h ago', 'Started Dec 19, 8:14 AM · Version 2'],
    place: '',
  })
  const local = planSummary(
    { status: 'executed', mode: 'review', filesModified: 4, git: { isRepo: true, branch: 'main' } },
    { ...words, verdict: 'Approved', duration: 'Ran for 2h 5m', folder: 'api', file: 'plans/rate.plan.md' },
  )
  assert.equal(local.answers, '')
  assert.deepEqual(local.lines, ['Approved · Ran for 2h 5m', 'Started Dec 19, 8:14 AM · Review mode · 4 files changed'])
  assert.equal(local.place, 'api · main · plans/rate.plan.md')
  const live = planSummary({ status: 'running', agentConnected: true, executionActive: true, executionStep: 'Alerts' }, words)
  assert.equal(live.answers, 'Nothing to answer')
  assert.deepEqual(live.lines.slice(0, 2), ['Working on: Alerts', 'Agent connected now'])
  // The local service can count a question before any answer count.
  assert.equal(planSummary({ status: 'running' }, { ...words, asking: 2 }).answers, '2 to answer')
  assert.equal(planSummary({ status: 'running' }, { ...words, agentSeen: '' }).lines[0], 'No agent connected')
})

test('the phase bar has a part per phase, in the color of the ring', () => {
  const parts = (html: string, part: string) => html.split(`data-part="${part}"`).length - 1
  const working = phaseBar('active', 0, 2, 4, true)
  assert.deepEqual([working.split('<i').length - 1, parts(working, 'done'), parts(working, 'now')], [4, 2, 1])
  assert.match(working, /data-tone="on"/)
  assert.match(phaseBar('idle', 1, 0, 4, false), /data-tone="on"/)
  // Without an agent nothing is being worked on.
  assert.equal(parts(phaseBar('idle', 0, 2, 4, true), 'now'), 0)
  assert.match(phaseBar('idle', 0, 2, 4, false), /data-tone="idle"/)
  assert.match(phaseBar('executed', 0, 4, 4, false), /data-tone="done"/)
  assert.equal(phaseBar('idle', 0, 0, 0, false), '')
  const many = phaseBar('idle', 0, 10, 40, false)
  assert.equal(many.split('<i').length - 1, 2)
  assert.match(many, /flex-grow:10.*flex-grow:30/)
})

test('the activity numbers leave out files and folders on the hosted app', () => {
  const summary = { plans: 5, started: 2, phaseDone: 9, phaseTotal: 24, active: 1, running: 12, questions: 4, filesModified: 7, folders: 2 }
  const hosted = Object.fromEntries(summaryFacts(summary, '4h 5m', false))
  assert.deepEqual([hosted['Plans used'], hosted['Work time'], hosted['Phases done'], hosted['Agents connected']], ['5', '4h 5m', '9 of 24', '1 of 12'])
  assert.equal(hosted['Files modified'], undefined)
  assert.equal(Object.fromEntries(summaryFacts(summary, '4h 5m', true))['Files modified'], '7')
})

test('the local dashboard inlines the shared row helpers', () => {
  const html = renderDashboardPage()
  for (const name of ['openQuestions', 'planActivity', 'lastUsedAt', 'listPlans', 'planSummary', 'phaseBar', 'planPlace', 'progressRing', 'summaryFacts', 'rangeText']) {
    assert.match(html, new RegExp(`const ${name} = \\((async )?function`), name)
  }
})
