import { expect, test } from 'bun:test'
import { HOSTED_SERVER_INSTRUCTIONS } from '../src/host/mcpTools'
import { SERVER_INSTRUCTIONS } from '../src/mcp/planTools'

/** Claude Code cuts longer server instructions, and the agent does not see the end. */
const MAX_INSTRUCTIONS = 2048

for (const [server, instructions] of [
  ['this computer', SERVER_INSTRUCTIONS],
  ['account', HOSTED_SERVER_INSTRUCTIONS],
] as const) {
  test(`the ${server} server's instructions fit and start with the rule to keep the plan current`, () => {
    expect(instructions.length).toBeLessThanOrEqual(MAX_INSTRUCTIONS)
    const rule = instructions.indexOf('KEEP THE PLAN CURRENT')
    expect(rule).toBeGreaterThan(0)
    expect(rule).toBeLessThan(instructions.indexOf('\n1. '))
  })
}
