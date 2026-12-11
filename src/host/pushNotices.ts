import type { PushNotice } from '../webPush'
import type { Outbound } from './planRoom'

/** Notices longer than this are cut, so a push stays small and a lock screen stays readable. */
const BODY_LIMIT = 140

/** What on a plan the agent did that the person should hear about while the page is closed. */
export type PushTrigger = 'review' | 'reply' | 'addressed'

/**
 * The notices for one write to a plan. Only the agent's writes notify: the person already knows
 * what they did themselves. A plan ready for review, a reply to a comment, and a comment the agent
 * addressed are the moments the agent is waiting on, or has answered, the person.
 */
export function pushNoticesFor(input: {
  planId: string
  title: string
  trigger: PushTrigger
  outbound: Outbound[]
}): PushNotice[] {
  const title = input.title.trim() || 'Living Plan'
  const url = `/plans/${input.planId}`
  if (input.trigger === 'review') {
    const entered = input.outbound.some((item) => item.event === 'mode' && (item.data as { mode?: unknown } | null)?.mode === 'review')
    if (!entered) return []
    return [{ title, body: 'Ready for your review.', tag: `${input.planId}:review`, url }]
  }
  const comment = input.outbound.find((item) => item.event === 'comment')?.data as
    | { id?: unknown; text?: unknown; replies?: Array<{ text?: unknown }> }
    | undefined
  if (!comment || typeof comment.id !== 'string') return []
  if (input.trigger === 'reply') {
    const last = comment.replies?.at(-1)?.text
    const body = typeof last === 'string' && last.trim() ? `Agent replied: ${clip(last)}` : 'The agent replied to your comment.'
    return [{ title, body, tag: `${input.planId}:comment:${comment.id}`, url }]
  }
  const quoted = typeof comment.text === 'string' && comment.text.trim() ? `Addressed: ${clip(comment.text)}` : 'The agent addressed your comment.'
  return [{ title, body: quoted, tag: `${input.planId}:comment:${comment.id}`, url }]
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > BODY_LIMIT ? `${flat.slice(0, BODY_LIMIT - 1)}…` : flat
}
