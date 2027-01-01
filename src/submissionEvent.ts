import type { PlanSubmissionEvent } from './types'

/** A stored submission row from `hello.pending` or a `notice` event. */
export function submissionEvent(value: unknown): PlanSubmissionEvent | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<PlanSubmissionEvent>
  if (typeof record.id !== 'string' || !record.id) return null
  if (typeof record.seq !== 'number' || !Number.isFinite(record.seq)) return null
  if (record.event !== 'interaction' && record.event !== 'review' && record.event !== 'comment' && record.event !== 'edit') return null
  return {
    id: record.id,
    seq: record.seq,
    event: record.event,
    data: record.data,
    createdAt: typeof record.createdAt === 'number' ? record.createdAt : 0,
    deliveredAt: typeof record.deliveredAt === 'number' ? record.deliveredAt : null,
  }
}

/** Submissions still waiting for an agent. `delivered_at` is empty on the server. */
export function pendingFromHello(data: unknown): PlanSubmissionEvent[] {
  if (!data || typeof data !== 'object') return []
  const pending = (data as { pending?: unknown }).pending
  if (!Array.isArray(pending)) return []
  return pending.flatMap((entry) => {
    const submission = submissionEvent(entry)
    return submission && submission.deliveredAt == null ? [submission] : []
  })
}
