/**
 * Shared by the local session and the hosted plan: how a review round starts.
 *
 * Entering review clears the previous verdict so the person can give a new one. A verdict the agent
 * has not received yet is the exception. It is kept, and `set_mode` review is refused until
 * `wait_for_events` delivers it.
 */

/** Refusal for `set_mode` review while the person's last verdict is still waiting for the agent. */
export const UNREAD_VERDICT =
  'The person already sent a review verdict that no agent has received. Call wait_for_events to read it, then switch mode again.'

export const INVALID_ITERATION = 'iteration must be a whole number of 1 or more'

/** A review round number from a request body. `undefined` keeps the round. `'invalid'` is a bad value. */
export function readIteration(value: unknown): number | undefined | 'invalid' {
  if (value === undefined || value === null) return undefined
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1) return 'invalid'
  return number
}

/**
 * The round a review starts on. A round the caller named wins. Otherwise reopening review after an
 * iterate verdict moves to the next round, and any other entry keeps the current one.
 */
export function nextReviewRound(current: number, lastDecision: string | undefined, named?: number): number {
  if (named !== undefined) return named
  return lastDecision === 'iterate' ? current + 1 : current
}
