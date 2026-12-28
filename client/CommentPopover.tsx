import { Circle, CircleCheck } from 'lucide-react'
import { useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent, RefObject } from 'react'
import type { PlanComment } from '../src/types.ts'
import { CommentProgress } from './CommentProgress.tsx'
import { CommentReply } from './CommentReply.tsx'
import { useFollowNewest } from './followNewest.ts'
import type { PlanPartElement } from './planParts.ts'
import { Bubble, BubbleContent } from './ui/Bubble.tsx'
import { Button } from './ui/button.tsx'
import { isSendShortcut, SendShortcut } from './ui/Kbd.tsx'
import { Message, MessageContent, MessageFooter } from './ui/Message.tsx'
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle } from './ui/Popover.tsx'
import { Textarea } from './ui/Textarea.tsx'

export type CommentPopoverProps = {
  open: boolean
  anchor: PlanPartElement | null
  title: string
  excerpt: string
  comments: PlanComment[]
  sending: boolean
  error: string
  freshReplyIds?: ReadonlySet<string>
  onOpenChange: (open: boolean) => void
  onSend: (text: string) => Promise<void>
  onAddress: (id: string) => void
  onReplySettled?: (id: string) => void
}

type CommentStatusProps = {
  comment: PlanComment
  onAddress: () => void
}

function CommentStatus({ comment, onAddress }: CommentStatusProps) {
  if (comment.addressedAt) {
    return (
      <span className="plan-comment-status is-addressed">
        <CircleCheck size={14} strokeWidth={2.25} aria-hidden="true" />
        Addressed
      </span>
    )
  }
  if (comment.addressingAt) {
    return (
      <span className="plan-comment-status is-addressing">
        <CommentProgress />
        Addressing
      </span>
    )
  }
  return (
    <span className="plan-comment-status is-pending">
      <Circle size={14} strokeWidth={2.25} aria-hidden="true" />
      Pending
      <button type="button" className="plan-comment-address" onClick={onAddress}>
        Mark addressed
      </button>
    </span>
  )
}

type CommentListProps = Pick<CommentPopoverProps, 'comments' | 'freshReplyIds' | 'onAddress' | 'onReplySettled'> & {
  followRef: RefObject<(() => void) | null>
}

/** Mounted each time the popover opens on a part, so it starts at the newest comment. */
function CommentList({ comments, freshReplyIds, onAddress, onReplySettled, followRef }: CommentListProps) {
  const list = useRef<HTMLDivElement>(null)
  const fresh = comments.flatMap((comment) => comment.replies ?? []).filter((reply) => freshReplyIds?.has(reply.id))
  followRef.current = useFollowNewest(list, { open: true, replyId: fresh[fresh.length - 1]?.id ?? null })
  return (
    <div ref={list} className="plan-comment-chat">
      {comments.map((comment) => (
        <div key={comment.id} className="plan-comment-turn">
          <Message align="end">
            <MessageContent>
              <Bubble variant="muted" align="end">
                <BubbleContent>{comment.text}</BubbleContent>
              </Bubble>
              <MessageFooter>
                <CommentStatus comment={comment} onAddress={() => onAddress(comment.id)} />
              </MessageFooter>
            </MessageContent>
          </Message>
          {(comment.replies ?? []).map((reply) => (
            <Message key={reply.id} align="start">
              <MessageContent>
                <Bubble variant="ghost" align="start">
                  <BubbleContent>
                    <CommentReply
                      reply={{ id: reply.id, text: reply.text, fresh: freshReplyIds?.has(reply.id) }}
                      onSettled={onReplySettled}
                    />
                  </BubbleContent>
                </Bubble>
              </MessageContent>
            </Message>
          ))}
        </div>
      ))}
    </div>
  )
}

export function CommentPopover({
  open,
  anchor,
  title,
  excerpt,
  comments,
  sending,
  error,
  freshReplyIds,
  onOpenChange,
  onSend,
  onAddress,
  onReplySettled,
}: CommentPopoverProps) {
  const [draft, setDraft] = useState('')
  const follow = useRef<(() => void) | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || sending) return
    follow.current?.()
    try {
      await onSend(text)
      setDraft('')
    } catch {
      // PlanSelector keeps the error next to the field.
    }
  }

  function onDraftKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!isSendShortcut(event)) return
    event.preventDefault()
    if (sending || event.currentTarget.value.trim().length === 0) return
    event.currentTarget.form?.requestSubmit()
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange} modal={false}>
      <PopoverContent
        className="plan-comment-popover"
        anchor={anchor}
        side="right"
        align="start"
        sideOffset={10}
        collisionPadding={{ top: 12, right: 12, bottom: 88, left: 12 }}
        collisionAvoidance={{ side: 'shift', align: 'shift', fallbackAxisSide: 'none' }}
        finalFocus={false}
      >
        <PopoverHeader>
          <PopoverTitle title={title}>{title}</PopoverTitle>
          {excerpt ? <PopoverDescription>{excerpt}</PopoverDescription> : null}
        </PopoverHeader>
        {comments.length > 0 ? (
          <CommentList
            key={comments[0]?.partId}
            comments={comments}
            freshReplyIds={freshReplyIds}
            onAddress={onAddress}
            onReplySettled={onReplySettled}
            followRef={follow}
          />
        ) : null}
        <form className="plan-comment-form" onSubmit={(event) => void submit(event)}>
          <Textarea
            value={draft}
            rows={3}
            placeholder="Message for the agent"
            aria-label="Message for the agent"
            aria-keyshortcuts="Control+Enter Meta+Enter"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onDraftKeyDown}
          />
          {error ? <p className="plan-comment-error">{error}</p> : null}
          <div className="plan-comment-actions">
            <SendShortcut />
            <Button type="submit" variant="primary" disabled={sending || draft.trim().length === 0}>
              {sending ? 'Sending' : 'Send'}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  )
}
