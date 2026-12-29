import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent, KeyboardEvent, PointerEvent } from 'react'
import { ArrowUp, Circle, CircleCheck, CircleX, MessageSquare, PanelLeft, PanelRight, TriangleAlert, X } from 'lucide-react'
import { CommentProgress } from './CommentProgress.tsx'
import { CommentReply, type CommentReplyView } from './CommentReply.tsx'
import { useFollowNewest } from './followNewest.ts'
import {
  announceRoom,
  clampPaneWidth,
  clearPane,
  DEFAULT_PANE_WIDTH,
  keepReadingPlace,
  maxPaneWidth,
  MIN_PANE_WIDTH,
  publishSheet,
  publishSidePane,
  readPanePreference,
  savePanePreference,
  shareReadingPlace,
  SHEET_QUERY,
  sheetRest,
  type SheetSize,
} from './messagesPane.ts'
import { Bubble, BubbleContent } from './ui/Bubble.tsx'
import { Button } from './ui/button.tsx'
import { isSendShortcut, SendShortcut } from './ui/Kbd.tsx'
import { Message, MessageContent, MessageFooter } from './ui/Message.tsx'

export type AgentMessageStatus = 'working' | 'implemented' | 'errored' | 'issues' | 'pending'

export type AgentMessage = {
  id: string
  text: string
  status: AgentMessageStatus
  replies?: CommentReplyView[]
}

export type AgentMessageTrayProps = {
  messages: AgentMessage[]
  sending: boolean
  /** The newest reply to a message. A change while the pane is closed marks the Messages button. */
  attentionKey?: string | null
  onSend: (text: string) => Promise<void>
  onReplySettled?: (id: string) => void
}

type MessageStateProps = {
  status: AgentMessageStatus
}

function MessageState({ status }: MessageStateProps) {
  if (status === 'working') {
    return (
      <span className="plan-agent-status is-working">
        <CommentProgress label="Working" />
        Working
      </span>
    )
  }
  if (status === 'implemented') {
    return (
      <span className="plan-agent-status is-implemented">
        <CircleCheck aria-hidden="true" size={16} />
        Implemented
      </span>
    )
  }
  if (status === 'errored') {
    return (
      <span className="plan-agent-status is-errored">
        <CircleX aria-hidden="true" size={16} />
        Errored
      </span>
    )
  }
  if (status === 'issues') {
    return (
      <span className="plan-agent-status is-issues">
        <TriangleAlert aria-hidden="true" size={16} />
        Had issues
      </span>
    )
  }
  return (
    <span className="plan-agent-status is-pending">
      <Circle aria-hidden="true" size={16} />
      Pending
    </span>
  )
}

/** The pane's own transition, and a little more, so its last frame counts. */
const MOVE_MS = 220
const SETTLE_MS = MOVE_MS + 80
const SHEET_HEIGHT: Record<SheetSize, string> = {
  half: '50svh',
  full: 'calc(100svh - var(--titlebar-offset) - 3.5rem)',
}

function subscribeSheet(onChange: () => void): () => void {
  const query = window.matchMedia(SHEET_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function useIsSheet(): boolean {
  return useSyncExternalStore(subscribeSheet, () => window.matchMedia(SHEET_QUERY).matches)
}

function useWindowWidth(): number {
  const subscribe = (onChange: () => void) => {
    window.addEventListener('resize', onChange)
    return () => window.removeEventListener('resize', onChange)
  }
  return useSyncExternalStore(subscribe, () => document.documentElement.clientWidth)
}

function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function AgentMessageTray({
  messages,
  sending,
  attentionKey,
  onSend,
  onReplySettled,
}: AgentMessageTrayProps) {
  const isSheet = useIsSheet()
  const windowWidth = useWindowWidth()
  const [preference, setPreference] = useState(readPanePreference)
  // A phone starts with the plan alone, whatever the pane was in a wider window.
  const [open, setOpen] = useState(() => preference.open && !window.matchMedia(SHEET_QUERY).matches)
  const [sheet, setSheet] = useState<SheetSize>('half')
  // Changing sides: out on one, then in on the other.
  const [leaving, setLeaving] = useState(false)
  const [dragging, setDragging] = useState(false)
  // The key is set only by a reply that arrived on this page. One that is there already came together
  // with the first message, which is what puts this component on the page.
  const [unread, setUnread] = useState<string | null>(() => (open ? null : (attentionKey ?? null)))
  const [openingReply, setOpeningReply] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const pane = useRef<HTMLElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const focusNext = useRef<'composer' | 'toggle' | null>(null)
  /** The press that ended a drag also clicks the handle under it. */
  const dragged = useRef(false)
  const seenReply = useRef(attentionKey ?? null)
  const { side } = preference
  const width = clampPaneWidth(preference.width, windowWidth)
  const shown = open && !leaving

  // Before useFollowNewest: the list has its size when that looks for the reply to show.
  useLayoutEffect(() => {
    if (!shown) clearPane()
    else if (isSheet) publishSheet(SHEET_HEIGHT[sheet])
    else publishSidePane(side, width)
  }, [shown, isSheet, sheet, side, width, windowWidth])

  const followNewest = useFollowNewest(list, { open, replyId: openingReply })

  useEffect(() => {
    if (!attentionKey || attentionKey === seenReply.current) return
    seenReply.current = attentionKey
    if (!open) setUnread(attentionKey)
  }, [attentionKey, open])

  useEffect(() => () => clearPane(), [])
  useEffect(shareReadingPlace, [])

  // Whatever measures the page does it once the pane has its new size.
  useEffect(() => {
    if (dragging) return
    announceRoom()
    const timer = window.setTimeout(announceRoom, SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [shown, isSheet, side, width, dragging])

  useEffect(() => {
    const target = focusNext.current
    focusNext.current = null
    if (target === 'composer') composer.current?.focus({ preventScroll: true })
    if (target === 'toggle') toggle.current?.focus({ preventScroll: true })
  }, [open])

  useEffect(() => {
    if (!leaving) return
    const timer = window.setTimeout(() => {
      update({ side: side === 'left' ? 'right' : 'left' })
      setLeaving(false)
    }, MOVE_MS)
    return () => window.clearTimeout(timer)
  }, [leaving])

  function update(change: Partial<typeof preference>) {
    setPreference((current) => {
      const next = { ...current, ...change }
      savePanePreference(next)
      return next
    })
  }

  function show(next: boolean, focus: 'composer' | 'toggle' | null) {
    if (next === open) return
    if (!isSheet) keepReadingPlace(SETTLE_MS)
    // An open sheet is not remembered: a phone starts with the plan alone. A closed one is, so a
    // window made wide again does not bring the pane back.
    if (!isSheet || !next) update({ open: next })
    if (next) {
      setSheet('half')
      setOpeningReply(unread)
      setUnread(null)
    } else {
      setOpeningReply(null)
    }
    focusNext.current = focus
    setOpen(next)
  }

  function onToggleClick() {
    // On a touch screen the keyboard would cover what the person opened the pane to read.
    const coarse = window.matchMedia('(hover: none), (pointer: coarse)').matches
    show(true, coarse ? null : 'composer')
  }

  function changeSide() {
    if (leaving) return
    keepReadingPlace(2 * SETTLE_MS)
    if (reducedMotion()) update({ side: side === 'left' ? 'right' : 'left' })
    else setLeaving(true)
  }

  function resizeTo(next: number) {
    keepReadingPlace(SETTLE_MS)
    update({ width: clampPaneWidth(next, windowWidth) })
  }

  function onEdgePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    event.preventDefault()
    const edge = event.currentTarget
    edge.setPointerCapture(event.pointerId)
    const correct = keepReadingPlace()
    const from = event.clientX
    const toward = side === 'left' ? 1 : -1
    let next = width
    const move = (moved: globalThis.PointerEvent) => {
      next = clampPaneWidth(width + (moved.clientX - from) * toward, document.documentElement.clientWidth)
      publishSidePane(side, next)
      correct()
    }
    const done = () => {
      edge.removeEventListener('pointermove', move)
      edge.removeEventListener('pointerup', done)
      edge.removeEventListener('pointercancel', done)
      delete document.documentElement.dataset.paneDragging
      setDragging(false)
      update({ width: next })
    }
    document.documentElement.dataset.paneDragging = ''
    setDragging(true)
    edge.addEventListener('pointermove', move)
    edge.addEventListener('pointerup', done)
    edge.addEventListener('pointercancel', done)
  }

  function onEdgeKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const right = event.key === 'ArrowRight' ? 20 : event.key === 'ArrowLeft' ? -20 : 0
    if (!right) return
    event.preventDefault()
    resizeTo(width + (side === 'left' ? right : -right))
  }

  function onSheetPointerDown(event: PointerEvent<HTMLElement>) {
    dragged.current = false
    if (!isSheet || event.button !== 0 || !pane.current) return
    if (event.target instanceof Element && event.target.closest('.plan-agent-pane-tools')) return
    const node = pane.current
    const held = event.currentTarget
    held.setPointerCapture(event.pointerId)
    const from = event.clientY
    const height = node.offsetHeight
    const top = Math.max(0, document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 0)
    let last = from
    let speed = 0
    const move = (moved: globalThis.PointerEvent) => {
      if (Math.abs(moved.clientY - from) < 5 && !dragged.current) return
      dragged.current = true
      document.documentElement.dataset.paneDragging = ''
      speed = moved.clientY - last
      last = moved.clientY
      publishSheet(`${Math.max(60, Math.min(window.innerHeight - top - 56, height + from - last))}px`)
    }
    const done = (ended: globalThis.PointerEvent) => {
      held.removeEventListener('pointermove', move)
      held.removeEventListener('pointerup', done)
      held.removeEventListener('pointercancel', done)
      if (!dragged.current) return
      const part = node.offsetHeight / window.innerHeight
      delete document.documentElement.dataset.paneDragging
      const rest = ended.type === 'pointercancel' ? sheet : sheetRest(part, speed, sheet)
      if (rest === 'closed') return show(false, null)
      publishSheet(SHEET_HEIGHT[rest])
      setSheet(rest)
    }
    held.addEventListener('pointermove', move)
    held.addEventListener('pointerup', done)
    held.addEventListener('pointercancel', done)
  }

  const working = messages.some((message) => message.status === 'working')
  const label = [
    working ? 'Messages in progress' : 'Show messages sent to the agent',
    messages.length > 0 ? `${messages.length} in total` : '',
    unread ? 'new reply' : '',
  ].filter(Boolean).join(', ')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const text = draft.trim()
    if (!text || sending) return
    followNewest()
    await onSend(text)
    setDraft('')
  }

  function onDraftKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!isSendShortcut(event)) return
    event.preventDefault()
    if (sending || event.currentTarget.value.trim().length === 0) return
    event.currentTarget.form?.requestSubmit()
  }

  const otherSide = side === 'left' ? 'right' : 'left'
  const SideIcon = side === 'left' ? PanelRight : PanelLeft

  return (
    <>
      {open ? null : (
        <div className="plan-agent-dock">
          <Button
            ref={toggle}
            type="button"
            className={['plan-agent-toggle', working ? 'is-working' : '', unread ? 'has-reply' : ''].filter(Boolean).join(' ')}
            aria-expanded={false}
            aria-controls="plan-agent-pane"
            aria-label={label}
            title="Messages"
            onClick={onToggleClick}
          >
            {working && unread ? <CommentProgress label="Working" /> : <MessageSquare size={20} aria-hidden="true" />}
            {unread ? <span className="plan-agent-new">New reply</span> : null}
          </Button>
        </div>
      )}
      <aside
        ref={pane}
        id="plan-agent-pane"
        className={shown ? 'plan-agent-pane is-open' : 'plan-agent-pane'}
        role="region"
        aria-label="Messages sent to the agent"
        data-side={side}
        data-plan-grab-ignore
        inert={!open}
      >
        <div className="plan-agent-pane-body">
          {isSheet ? (
            <button
              type="button"
              className="plan-agent-sheet-handle"
              aria-label={sheet === 'full' ? 'Make the messages half height' : 'Make the messages full height'}
              onPointerDown={onSheetPointerDown}
              onClick={() => {
                if (!dragged.current) setSheet(sheet === 'full' ? 'half' : 'full')
              }}
            />
          ) : (
            <div
              className="plan-agent-pane-edge"
              role="separator"
              tabIndex={0}
              aria-orientation="vertical"
              aria-label="Width of the messages pane"
              aria-valuenow={width}
              aria-valuemin={MIN_PANE_WIDTH}
              aria-valuemax={maxPaneWidth(windowWidth)}
              title="Drag to resize. Double-click to reset."
              onPointerDown={onEdgePointerDown}
              onDoubleClick={() => resizeTo(DEFAULT_PANE_WIDTH)}
              onKeyDown={onEdgeKeyDown}
            />
          )}
          <header className="plan-agent-chat-header" onPointerDown={onSheetPointerDown}>
            <div>
              <p className="plan-agent-chat-title">Messages</p>
              <p className="plan-agent-chat-subtitle">Ask the agent to change the plan.</p>
            </div>
            <div className="plan-agent-pane-tools">
              {isSheet ? null : (
                <button type="button" aria-label={`Move messages to the ${otherSide}`} title={`Move to the ${otherSide}`} onClick={changeSide}>
                  <SideIcon size={18} aria-hidden="true" />
                </button>
              )}
              <button type="button" aria-label="Close messages" title="Close" onClick={() => show(false, 'toggle')}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          </header>
          <div ref={list} className="plan-agent-messages">
            {messages.length > 0 ? (
              <div className="plan-agent-chat">
                {messages.map((message) => (
                  <div key={message.id} className="plan-agent-turn">
                    <Message align="end">
                      <MessageContent>
                        <Bubble variant="muted" align="end">
                          <BubbleContent>{message.text}</BubbleContent>
                        </Bubble>
                        <MessageFooter>
                          <MessageState status={message.status} />
                        </MessageFooter>
                      </MessageContent>
                    </Message>
                    {(message.replies ?? []).map((reply) => (
                      <Message key={reply.id} align="start">
                        <MessageContent>
                          <Bubble variant="ghost" align="start">
                            <BubbleContent>
                              <CommentReply reply={reply} onSettled={onReplySettled} />
                            </BubbleContent>
                          </Bubble>
                        </MessageContent>
                      </Message>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <p className="plan-agent-empty">No messages yet</p>
            )}
          </div>
          <form className="plan-agent-composer" onSubmit={(event) => void submit(event)}>
            <textarea
              ref={composer}
              className="plan-agent-composer-input"
              rows={2}
              value={draft}
              placeholder="Add a message"
              aria-label="Add a message"
              aria-keyshortcuts="Control+Enter Meta+Enter"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onDraftKeyDown}
            />
            <div className="plan-agent-composer-bar">
              <SendShortcut />
              <button
                type="submit"
                className="plan-agent-send"
                aria-label={sending ? 'Sending' : 'Send'}
                disabled={sending || draft.trim().length === 0}
              >
                <ArrowUp size={16} aria-hidden="true" />
              </button>
            </div>
          </form>
        </div>
      </aside>
    </>
  )
}
