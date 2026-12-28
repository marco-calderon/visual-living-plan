type Ordered = { id?: unknown; createdAt?: unknown }

/** When a comment was submitted. A comment without a time counts as the oldest. */
function submittedAt(comment: Ordered): number {
  return typeof comment.createdAt === 'number' && Number.isFinite(comment.createdAt) ? comment.createdAt : 0
}

/** A comment this device still holds in its outbox. It has the device's time, not the host's. */
function isWaiting(comment: Ordered): boolean {
  return typeof comment.id === 'string' && comment.id.startsWith('pending:')
}

/**
 * Comments oldest first, by the time they were submitted: the order the host stores them in, and the
 * order the comment popover and the messages tray show them in. The device copy keeps rows by their
 * random id, so the page cannot trust the order a source hands it. Comments still waiting to be sent
 * go last, because the device clock that timed them can differ from the host's. Comments with the
 * same time keep the order they came in.
 */
export function inSubmissionOrder<T extends Ordered>(comments: readonly T[]): T[] {
  return [...comments].sort(
    (left, right) => Number(isWaiting(left)) - Number(isWaiting(right)) || submittedAt(left) - submittedAt(right),
  )
}

/**
 * A review note placed among messages listed oldest first. The note was sent with the review, after
 * the comments it carried, so it goes below the newest of them that is listed, or last when none is.
 */
export function withReviewNote<T extends { id: string }>(messages: readonly T[], note: T, carried: readonly string[]): T[] {
  const ids = new Set(carried)
  const newest = messages.reduce((found, message, index) => (ids.has(message.id) ? index : found), -1)
  const at = newest === -1 ? messages.length : newest + 1
  return [...messages.slice(0, at), note, ...messages.slice(at)]
}
