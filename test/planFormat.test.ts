import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { PLAN_FORMAT_OUT, planFormatModule } from '../scripts/build-plan-format'
import { PLAN_FORMAT } from '../src/planFormat.generated'

test('the plan_format text matches the skill files (run bun run build:plan-format)', () => {
  expect(readFileSync(PLAN_FORMAT_OUT, 'utf8')).toBe(planFormatModule())
})

test('the plan_format text has the reference and an example with a workflow', () => {
  expect(PLAN_FORMAT).toContain('# Live Plan primitives')
  expect(PLAN_FORMAT).toContain('# Example plan')
  expect(PLAN_FORMAT).toContain('<workflow id="rollout"')
})
