import { describe, expect, test } from 'bun:test'
import { progressPlan } from '../e2e/fixtures/progressPlans.ts'
import { planChanges } from '../src/liveChanges.ts'
import type { ProgressPlan } from '../src/planSteps.ts'

type Rows = Parameters<typeof progressPlan>[4]
const plan = (rows: Rows, extra: Partial<ProgressPlan> = {}) => progressPlan('trail', 'Trail map', null, 0, rows, extra)
const START: Rows = [['Pick', 'Phase', 'active'], ['Build', 'Phase', 'pending']]

describe('planChanges', () => {
  test('names the steps whose icon is another one', () => {
    const changes = planChanges([plan(START)], [plan([['Pick', 'Phase', 'done'], ['Build', 'Phase', 'active'], ['Ship', 'Phase', 'pending']])])
    expect(changes.get('trail')).toEqual({ added: false, steps: new Set(['s0', 's1', 's2']) })
  })

  test('a question counts while the plan is open', () => {
    const asking: Rows = [['Pick', 'Phase', 'active'], ['Build', 'Phase', 'asks']]
    expect(planChanges([plan(START)], [plan(asking)]).get('trail')?.steps).toEqual(new Set(['s1']))
    const ended = { status: 'executed' as const }
    expect(planChanges([plan(START, ended)], [plan(asking, { ...ended, pendingCount: 0 })]).size).toBe(0)
  })

  test('a new plan is added, and one that is gone or only moved is no change', () => {
    const other = { ...plan(START), id: 'photos' }
    expect(planChanges([other], [plan(START), other])).toEqual(new Map([['trail', { added: true, steps: new Set() }]]))
    expect(planChanges([plan(START), other], [other]).size).toBe(0)
    expect(planChanges([plan(START), other], [{ ...other, title: 'New name', heartbeatAt: 5 }, plan(START)]).size).toBe(0)
  })

  test('steps that are read for the first time are no change', () => {
    expect(planChanges([{ ...plan(START), steps: null }], [plan(START)]).size).toBe(0)
  })

  test('a plan that ends is changed', () => {
    expect(planChanges([plan(START)], [plan(START, { status: 'executed' })]).has('trail')).toBe(true)
  })
})
