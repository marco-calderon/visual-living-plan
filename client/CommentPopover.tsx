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
  /** The agent reply that opened the popover, if one did. */
  openingReplyId: string | null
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

type CommentListProps = Pick<CommentPopoverProps, 'comments' | 'freshReplyIds' | 'openingReplyId' | 'onAddress' | 'onReplySettled'> & {
  listRef: RefObject<HTMLDivElement | null>
  followRef: RefObject<(() => void) | null>
}

/** Mounted each time the popover opens on a part, so it starts at the newest comment. */
function CommentList({ comments, freshReplyIds, openingReplyId, onAddress, onReplySettled, listRef, followRef }: CommentListProps) {
  followRef.current = useFollowNewest(listRef, { open: true, replyId: openingReplyId })
  return (
    <div ref={listRef} className="plan-comment-chat" tabIndex={-1}>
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
  title: currentTitle,
  excerpt: currentExcerpt,
  comments: currentComments,
  sending,
  error,
  freshReplyIds,
  openingReplyId: currentReplyId,
  onOpenChange,
  onSend,
  onAddress,
  onReplySettled,
}: CommentPopoverProps) {
  // The part is let go as the popover closes. Its thread stays until the popover has faded out, or it would shrink on the way.
  const shown = useRef({ title: currentTitle, excerpt: currentExcerpt, comments: currentComments, openingReplyId: currentReplyId })
  if (open) {
    shown.current = { title: currentTitle, excerpt: currentExcerpt, comments: currentComments, openingReplyId: currentReplyId }
  }
  const { title, excerpt, comments, openingReplyId } = shown.current
  const [draft, setDraft] = useState('')
  const follow = useRef<(() => void) | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLTextAreaElement>(null)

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

  /**
   * By default the first button gets focus: "Mark addressed" on the oldest comment, which scrolls the
   * list up to it. The field gets it instead, or the list when a reply opened it or on a touch screen,
   * where the field would bring up the keyboard over the comments. Not the popup itself: that focus
   * does not scroll the page, and a reply can open the popover below the fold.
   */
  function firstFocus(): HTMLElement | boolean | null {
    if (comments.length === 0) return true
    if (openingReplyId || window.matchMedia('(pointer: coarse)').matches) return list.current
    return field.current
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
        initialFocus={firstFocus}
        className="plan-comment-popover"
        anchor={anchor}
        side="right"
        align="start"
        sideOffset={10}
        // Clear of the Messages button over the corner buttons. A short window has room only for the corner buttons.
        collisionPadding={{ top: 12, right: 12, bottom: window.innerHeight >= 640 ? 144 : 88, left: 12 }}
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
            openingReplyId={openingReplyId}
            onAddress={onAddress}
            onReplySettled={onReplySettled}
            listRef={list}
            followRef={follow}
          />
        ) : null}
        <form className="plan-comment-form" onSubmit={(event) => void submit(event)}>
          <Textarea
            ref={field}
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
