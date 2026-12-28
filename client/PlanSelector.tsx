import './chrome/mountChrome.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { inSubmissionOrder, withReviewNote } from '../src/commentOrder.ts'
import { replyArrival, replySurface } from '../src/commentReply.ts'
import type { PlanComment, ReviewResult } from '../src/types.ts'
import { AgentMessageTray, type AgentMessage, type AgentMessageStatus } from './AgentMessageTray.tsx'
import { ApproveButton } from './ApproveButton.tsx'
import { CommentPopover } from './CommentPopover.tsx'
import { CommentToggle } from './CommentToggle.tsx'
import { withoutSettled } from '../src/offlineSync.ts'
import { GrabOverlay } from './GrabOverlay.tsx'
import {
  blockIdFromPart,
  describe,
  findPartElement,
  highlightChangedPart,
  parentPart,
  childPart,
  partLabel,
  resolvePart,
  type PlanPart,
} from './planParts.ts'
import { UnaddressedMark } from './UnaddressedMark.tsx'
import { planContext, startOfflineEngine } from './offline/engine.ts'
import { sendPlanMutation } from './queryClient.tsx'
import { subscribePlanEvents } from './planEvents.ts'
import './planSelector.css'

type PlanWindow = Window & {
  __LIVE_PLAN_BASE__?: string
}

type Mark = {
  partId: string
  count: number
  top: number
  left: number
  busy: boolean
}

type SentReview = {
  note?: string
  ids: string[]
}

type HeldOverlay = {
  partId: string
  rect: DOMRect
  label: string
  enterFrom: { x: number; y: number } | null
}

function apiPath(path: string): string {
  const base = (window as PlanWindow).__LIVE_PLAN_BASE__ ?? ''
  return `${base}${path}`
}

type SessionMode = 'watch' | 'comment' | 'review'

function readMode(): SessionMode {
  const value = document.body.dataset.planMode
  if (value === 'comment' || value === 'review' || value === 'watch') return value
  return 'watch'
}

function readSentReview(): SentReview | null {
  const node = document.getElementById('living-plan-review')
  if (!node?.textContent) return null
  try {
    const parsed = JSON.parse(node.textContent) as ReviewResult | null
    if (parsed?.decision !== 'iterate') return null
    return {
      note: parsed.note,
      ids: (parsed.comments ?? []).flatMap((comment) => (comment.id ? [comment.id] : [])),
    }
  } catch {
    return null
  }
}
function readComments(): PlanComment[] {
  const node = document.getElementById('living-plan-comments')
  if (!node?.textContent) return []
  try {
    const parsed = JSON.parse(node.textContent) as PlanComment[]
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** The host's reason for a refusal: the `error` of a JSON body, or the text itself. */
function refusalReason(text: string): string {
  try {
    const parsed = JSON.parse(text) as { error?: unknown } | null
    if (typeof parsed?.error === 'string') return parsed.error
  } catch {
    // Plain text.
  }
  return text.trim()
}

function rectClose(left: DOMRect, right: DOMRect): boolean {
  return (
    Math.abs(left.top - right.top) < 0.5 &&
    Math.abs(left.left - right.left) < 0.5 &&
    Math.abs(left.width - right.width) < 0.5 &&
    Math.abs(left.height - right.height) < 0.5
  )
}

function planPanelOwns(target: Element): boolean {
  const panel = document.querySelector('[data-tab-panel="plan"]')
  if (!(panel instanceof HTMLElement) || panel.hidden) return false
  if (panel.contains(target)) return true
  if (target.closest('.mermaid-diagram')) return true
  const root = target.getRootNode()
  return root instanceof ShadowRoot && panel.contains(root.host)
}

function messageStatus(comment: PlanComment): AgentMessageStatus {
  if (comment.outcome === 'implemented' || comment.outcome === 'errored' || comment.outcome === 'issues') {
    return comment.outcome
  }
  if (comment.addressedAt) return 'implemented'
  if (comment.addressingAt) return 'working'
  return 'pending'
}

function upsert(comments: PlanComment[], comment: PlanComment): PlanComment[] {
  const index = comments.findIndex((entry) => entry.id === comment.id)
  if (index === -1) {
    const pending = comment.id.startsWith('pending:')
    const same = (entry: PlanComment) => entry.partId === comment.partId && entry.text === comment.text
    // A placeholder for a comment whose host copy is already here adds nothing.
    if (pending) {
      const placeholders = comments.filter((entry) => entry.id.startsWith('pending:') && same(entry)).length
      const hosted = comments.filter((entry) => !entry.id.startsWith('pending:') && same(entry)).length
      return hosted > placeholders ? comments : [...comments, comment]
    }
    // The host's copy of a comment this page queued replaces the queued placeholder.
    const placeholder = comments.findIndex((entry) => entry.id.startsWith('pending:') && same(entry))
    if (placeholder === -1) return [...comments, comment]
    const next = comments.slice()
    next[placeholder] = comment
    return next
  }
  const next = comments.slice()
  next[index] = comment
  return next
}

/** The tray's messages, oldest first. A reply stays under the message it answers. */
function trayMessages(
  comments: PlanComment[],
  review: SentReview | null,
  fresh: ReadonlySet<string>,
): AgentMessage[] {
  const messages: AgentMessage[] = inSubmissionOrder(comments).map((comment) => ({
    id: comment.id,
    text: comment.text,
    status: messageStatus(comment),
    replies: (comment.replies ?? []).map((reply) => ({
      id: reply.id,
      text: reply.text,
      fresh: fresh.has(reply.id),
    })),
  }))
  const note = review?.note?.trim()
  if (!review || !note) return messages
  return withReviewNote(messages, { id: 'review-note', text: note, status: 'pending' }, review.ids)
}

export function PlanSelector() {
  const [mode, setMode] = useState<SessionMode>(readMode)
  // A plan opens with comments off. Review keeps them off until the Comment button turns them on, so
  // a first click on the page reaches the plan instead of opening a comment.
  const [commentsOn, setCommentsOn] = useState(() => readMode() === 'comment')
  const modeRef = useRef(mode)
  modeRef.current = mode
  const enabled = mode === 'review' ? commentsOn : mode === 'comment'

  useEffect(() => {
    document.documentElement.dataset.comments = enabled ? 'on' : 'off'
    return () => {
      delete document.documentElement.dataset.comments
    }
  }, [enabled])
  const [comments, setComments] = useState<PlanComment[]>(() => inSubmissionOrder(readComments()))
  const commentsRef = useRef(comments)
  const [freshReplies, setFreshReplies] = useState<ReadonlySet<string>>(() => new Set())
  /** The agent reply that opened the comment popover. Null when the person opened it. */
  const [openingReply, setOpeningReply] = useState<string | null>(null)
  const [trayAttention, setTrayAttention] = useState<string | null>(null)
  const [replyReveal, setReplyReveal] = useState(false)
  const [hover, setHover] = useState<PlanPart | null>(null)
  const [locked, setLocked] = useState<PlanPart | null>(null)
  const [open, setOpen] = useState(false)
  const [hoverRect, setHoverRect] = useState<DOMRect | null>(null)
  const [enterFrom, setEnterFrom] = useState<{ x: number; y: number } | null>(null)
  const [heldOverlay, setHeldOverlay] = useState<HeldOverlay | null>(null)
  const [sentReview, setSentReview] = useState<SentReview | null>(readSentReview)
  const overlayVisibleRef = useRef(false)
  const iterateLocked = useRef(false)
  const approving = useRef(false)
  const [marks, setMarks] = useState<Mark[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const hoverRef = useRef(hover)
  const lockedRef = useRef(locked)
  hoverRef.current = hover
  lockedRef.current = locked

  const openComments = useMemo(
    () => comments.filter((comment) => comment.addressedAt == null),
    [comments],
  )
  const thread = useMemo(
    () => (locked ? inSubmissionOrder(comments.filter((comment) => comment.partId === locked.partId)) : []),
    [comments, locked],
  )

  useEffect(() => {
    const onDocument = (event: Event) => {
      const root = (event as CustomEvent<{ root?: Element }>).detail?.root
      setHover(null)
      if (!(root instanceof Element)) {
        setLocked(null)
        setOpen(false)
        return
      }
      const lockedPart = lockedRef.current?.partId
      const scope = root.getAttribute('data-plan-part')
      const touched =
        lockedPart != null &&
        (lockedPart === scope ||
          (scope != null && lockedPart.startsWith(scope + '/')) ||
          root.querySelector(`[data-plan-part="${CSS.escape(lockedPart)}"]`) != null)
      if (touched) {
        setLocked(null)
        setOpen(false)
      }
    }
    window.addEventListener('living-plan-document', onDocument)
    return () => window.removeEventListener('living-plan-document', onDocument)
  }, [])

  function followMode(next: unknown) {
    if (next !== 'watch' && next !== 'comment' && next !== 'review') return
    if (next === modeRef.current) return
    modeRef.current = next
    setMode(next)
    setCommentsOn(next === 'comment')
  }

  useEffect(() => {
    const onMode = (event: Event) => followMode((event as CustomEvent<{ mode?: SessionMode }>).detail?.mode)
    window.addEventListener('living-plan-mode', onMode)
    // The local page script forwards mode changes as `living-plan-mode`. The hosted page has no such
    // script, so the selector follows the host's events itself.
    const read = (event: MessageEvent): Record<string, unknown> | null => {
      try {
        const parsed = JSON.parse(event.data) as unknown
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
      } catch {
        return null
      }
    }
    const stopMode = subscribePlanEvents('mode', (event) => followMode(read(event)?.mode))
    const stopHello = subscribePlanEvents('hello', (event) => followMode(read(event)?.mode))
    const stopReview = subscribePlanEvents('review', (event) => {
      const decision = read(event)?.decision
      // Approve and deny return the session to watch.
      if (decision === 'approve' || decision === 'deny') followMode('watch')
    })
    return () => {
      window.removeEventListener('living-plan-mode', onMode)
      stopMode()
      stopHello()
      stopReview()
    }
  }, [])

  function commitComments(update: (current: PlanComment[]) => PlanComment[]) {
    // Kept oldest first whatever the source, so `comments.find` meets the earliest comment first.
    const next = inSubmissionOrder(update(commentsRef.current))
    commentsRef.current = next
    setComments(next)
  }

  function settleReply(id: string) {
    setFreshReplies((current) => {
      if (!current.has(id)) return current
      const next = new Set(current)
      next.delete(id)
      return next
    })
  }

  function revealReply(previous: PlanComment[], comment: PlanComment) {
    const arrival = replyArrival(previous, comment)
    if (!arrival) return
    setFreshReplies((current) => {
      const next = new Set(current)
      for (const id of arrival.replyIds) next.add(id)
      return next
    })
    const latest = arrival.replyIds[arrival.replyIds.length - 1] ?? null
    if (arrival.surface === 'minibar') {
      setTrayAttention(latest)
      return
    }
    highlightChangedPart(comment.partId)
    const element = findPartElement(comment.partId)
    if (!element) return
    const described = describe(element)
    setLocked(described)
    setHover(described)
    setHoverRect(described.element.getBoundingClientRect())
    setError('')
    setReplyReveal(true)
    setOpeningReply(latest)
    setOpen(true)
  }

  useEffect(() => {
    document.body.classList.toggle('plan-grab-armed', enabled)
    if (!enabled && !replyReveal) {
      setHover(null)
      setOpen(false)
      setLocked(null)
    }
    return () => document.body.classList.remove('plan-grab-armed')
  }, [enabled, replyReveal])

  async function approvePlan() {
    if (approving.current) return
    approving.current = true
    try {
      const response = await sendPlanMutation('review', apiPath('/api/review'), { decision: 'approve' })
      if (!response.ok && !response.queued) {
        const reason = refusalReason(response.text)
        const message = reason ? `Could not approve: ${reason}` : 'Could not approve'
        setError(message)
        window.showPlanToast?.(message, 'error')
        return
      }
      // Approve returns the session to watch. The host says so too, but the button goes now.
      followMode('watch')
    } finally {
      approving.current = false
    }
  }

  async function sendTrayMessage(text: string) {
    setSending(true)
    setError('')
    try {
      const response = await sendPlanMutation('comment', apiPath('/api/comments'), { partId: 'review:message', kind: 'message', text })
      if (!response.ok && !response.queued) throw new Error(refusalReason(response.text) || 'Could not send the message')
      const body = response.body as { comment?: PlanComment } | null
      if (body?.comment) commitComments((current) => upsert(current, body.comment as PlanComment))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send the message')
      throw cause
    } finally {
      setSending(false)
    }
  }

  async function toggleMode() {
    if (mode === 'review') {
      setCommentsOn((current) => !current)
      return
    }
    const next = mode === 'watch' ? 'comment' : 'watch'
    const response = await sendPlanMutation('mode', apiPath('/api/mode'), { mode: next })
    if (!response.ok && !response.queued) {
      // The comment box that shows `error` is closed here, so the reason goes in a toast.
      const reason = refusalReason(response.text)
      window.showPlanToast?.(reason ? `Could not change mode: ${reason}` : 'Could not change mode', 'error')
      return
    }
    setMode(next)
    setCommentsOn(next === 'comment')
  }

  useEffect(() => {
    return subscribePlanEvents('comment', (event) => {
      try {
        const comment = JSON.parse(event.data) as PlanComment
        if (!comment?.id || !comment.partId) return
        const previous = commentsRef.current
        commitComments((current) => upsert(current, comment))
        revealReply(previous, comment)
      } catch {
        // Ignore a malformed event.
      }
    })
  }, [])

  useEffect(() => {
    if (!enabled) return
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0) return
      const target = event.target
      if (!(target instanceof Element) || target.closest('[data-plan-grab-ignore]')) return
      if (!planPanelOwns(target)) return
      const part = resolvePart(target)
      if (!part) return
      event.preventDefault()
      event.stopPropagation()
      const described = describe(part)
      setOpeningReply(null)
      setLocked(described)
      setHover(described)
      setHoverRect(described.element.getBoundingClientRect())
      setError('')
      setOpen(true)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [enabled])

  useEffect(() => {
    if (!enabled || open) return
    const onMove = (event: PointerEvent) => {
      const hit = document.elementFromPoint(event.clientX, event.clientY)
      if (!(hit instanceof Element) || !planPanelOwns(hit)) {
        setHover(null)
        return
      }
      const part = resolvePart(hit)
      const current = hoverRef.current?.element
      if (!part) {
        setHover(null)
        return
      }
      if (part === current) return
      if (!current) setEnterFrom({ x: event.clientX, y: event.clientY })
      const described = describe(part)
      setHover(described)
      setHoverRect(described.element.getBoundingClientRect())
    }
    document.addEventListener('pointermove', onMove)
    return () => document.removeEventListener('pointermove', onMove)
  }, [enabled, open])

  useEffect(() => {
    if (!enabled || open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.closest('input, textarea, select') || target.isContentEditable)
      ) {
        return
      }
      const current = hoverRef.current?.element
      if (!current) return
      const next = event.key === 'ArrowUp' ? parentPart(current) : childPart(current)
      if (!next) return
      event.preventDefault()
      const described = describe(next)
      setHover(described)
      setHoverRect(described.element.getBoundingClientRect())
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [enabled, open])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'c' && event.key !== 'C') return
      if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.closest('input, textarea, select') || target.isContentEditable)
      ) {
        return
      }
      event.preventDefault()
      void toggleMode()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mode, commentsOn])

  useEffect(() => {
    const onReview = (event: Event) => {
      const detail = (event as CustomEvent<ReviewResult>).detail
      if (detail?.decision !== 'iterate') return
      setSentReview({
        note: detail.note,
        ids: (detail.comments ?? []).flatMap((comment) => (comment.id ? [comment.id] : [])),
      })
    }
    window.addEventListener('living-plan-review', onReview)
    return () => window.removeEventListener('living-plan-review', onReview)
  }, [])

  useEffect(() => {
    if (!sentReview || iterateLocked.current) return
    const first = comments.find(
      (comment) => sentReview.ids.includes(comment.id) && comment.addressingAt && comment.addressedAt == null,
    )
    if (!first) return
    const element = findPartElement(first.partId)
    if (!element) return
    iterateLocked.current = true
    const described = describe(element)
    setLocked(described)
    setHover(described)
    setHoverRect(element.getBoundingClientRect())
    setOpen(true)
  }, [sentReview, comments])

  useEffect(() => {
    const tracking = enabled || openComments.length > 0 || open
    if (!tracking) {
      setHoverRect(null)
      setMarks([])
      return
    }
    let frame = 0
    const measure = () => {
      const overlay = (open ? lockedRef.current : hoverRef.current)?.element
      if (overlay?.isConnected) {
        const rect = overlay.getBoundingClientRect()
        setHoverRect((current) => (current && rectClose(current, rect) ? current : rect))
      } else {
        setHoverRect(null)
      }

      const groups = new Map<string, { count: number; busy: boolean }>()
      for (const comment of openComments) {
        const current = groups.get(comment.partId) ?? { count: 0, busy: false }
        groups.set(comment.partId, {
          count: current.count + 1,
          busy: current.busy || comment.addressingAt != null,
        })
      }
      const next: Mark[] = []
      for (const [partId, group] of groups) {
        const element = findPartElement(partId)
        if (!element?.isConnected || element.closest('[hidden]')) continue
        const rect = element.getBoundingClientRect()
        if (rect.width < 2 && rect.height < 2) continue
        next.push({
          partId,
          count: group.count,
          busy: group.busy,
          top: rect.top - 8,
          left: rect.right - 8,
        })
      }
      setMarks((current) => {
        if (
          current.length === next.length &&
          current.every(
            (mark, index) =>
              mark.partId === next[index]?.partId &&
              mark.count === next[index]?.count &&
              mark.busy === next[index]?.busy &&
              Math.abs(mark.top - (next[index]?.top ?? 0)) < 0.5 &&
              Math.abs(mark.left - (next[index]?.left ?? 0)) < 0.5,
          )
        ) {
          return current
        }
        return next
      })
      frame = requestAnimationFrame(measure)
    }
    frame = requestAnimationFrame(measure)
    return () => cancelAnimationFrame(frame)
  }, [enabled, open, openComments])

  function openPart(partId: string) {
    const element = findPartElement(partId)
    if (!element) return
    const described = describe(element)
    setOpeningReply(null)
    setLocked(described)
    setHoverRect(described.element.getBoundingClientRect())
    setError('')
    setOpen(true)
  }

  async function send(text: string) {
    if (!locked) return
    setSending(true)
    setError('')
    try {
      const response = await sendPlanMutation('comment', apiPath('/api/comments'), {
        partId: locked.partId,
        kind: locked.kind,
        blockId: blockIdFromPart(locked.partId),
        excerpt: locked.excerpt,
        text,
      })
      if (!response.ok && !response.queued) throw new Error(refusalReason(response.text) || 'Could not send the comment')
      const body = response.body as { comment?: PlanComment } | null
      if (body?.comment) commitComments((current) => upsert(current, body.comment as PlanComment))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not send the comment')
      throw cause
    } finally {
      setSending(false)
    }
  }

  async function address(id: string) {
    const response = await sendPlanMutation('address', apiPath(`/api/comments/${encodeURIComponent(id)}/address`), {})
    if (!response.ok && !response.queued) return
    const body = response.body as { comment?: PlanComment } | null
    if (body?.comment) commitComments((current) => upsert(current, body.comment as PlanComment))
  }

  useEffect(() => {
    const context = planContext()
    let stop = () => {}
    void startOfflineEngine().then((engine) => {
      if (!engine?.available) return
      const paint = () => {
        if (!engine.hydrated) return
        const plan = engine.plan(context.id)
        // Offline, the page came from the shell cache and its mode can be older than the device copy.
        const stored = plan?.mode
        if (!navigator.onLine && (stored === 'watch' || stored === 'comment' || stored === 'review') && stored !== modeRef.current) {
          setMode(stored)
          setCommentsOn(stored === 'comment')
        }
        const saved = engine.comments(context.id)
        if (saved.length === 0 && !plan) return
        // A placeholder can sit beside the host's copy until the send settles. Show the comment once.
        const kept = new Set(withoutSettled(saved.filter((row) => row.pending), saved.filter((row) => !row.pending)))
        const rows = saved.filter((row) => !row.pending || kept.has(row))
        commitComments(() => rows.map((row) => row.comment as PlanComment))
      }
      paint()
      stop = engine.subscribe(paint)
    })
    return () => stop()
  }, [])

  const overlay = open ? locked : hover
  const heading = locked?.excerpt.trim() || (locked ? locked.kind.replaceAll('-', ' ') : 'Comment')
  const overlayLive = Boolean(overlay && hoverRect)
  overlayVisibleRef.current = overlayLive
  const shownOverlay =
    overlay && hoverRect
      ? {
          partId: overlay.partId,
          rect: hoverRect,
          label: partLabel(overlay.kind, overlay.excerpt),
          enterFrom,
        }
      : heldOverlay

  useEffect(() => {
    if (!overlay || !hoverRect) return
    setHeldOverlay({
      partId: overlay.partId,
      rect: hoverRect,
      label: partLabel(overlay.kind, overlay.excerpt),
      enterFrom,
    })
  }, [overlay, hoverRect, enterFrom])

  return (
    <>
      {shownOverlay ? (
        <GrabOverlay
          partId={shownOverlay.partId}
          rect={shownOverlay.rect}
          label={shownOverlay.label}
          enterFrom={shownOverlay.enterFrom}
          visible={overlayLive}
          onExited={() => {
            if (overlayVisibleRef.current) return
            setHeldOverlay(null)
          }}
        />
      ) : null}
      {marks.map((mark) => (
        <UnaddressedMark
          key={mark.partId}
          count={mark.count}
          busy={mark.busy}
          style={{ top: mark.top, left: mark.left }}
          onClick={() => openPart(mark.partId)}
        />
      ))}
      <CommentPopover
        open={open}
        anchor={locked?.element ?? null}
        title={heading}
        excerpt=""
        comments={thread}
        sending={sending}
        error={error}
        freshReplyIds={freshReplies}
        openingReplyId={openingReply}
        onOpenChange={(next) => {
          setOpen(next)
          if (!next) {
            setLocked(null)
            setReplyReveal(false)
            setOpeningReply(null)
          }
        }}
        onSend={send}
        onAddress={(id) => void address(id)}
        onReplySettled={settleReply}
      />
      <div className="plan-corner-actions">
        <CommentToggle enabled={enabled} onToggle={() => void toggleMode()} />
        {mode === 'review' && !sentReview ? <ApproveButton onApprove={() => void approvePlan()} /> : null}
      </div>
      {mode === 'review' || comments.some((comment) => replySurface(comment) === 'minibar') ? (
        <AgentMessageTray
          sending={sending}
          attentionKey={trayAttention}
          onSend={sendTrayMessage}
          onReplySettled={settleReply}
          messages={trayMessages(comments, sentReview, freshReplies)}
        />
      ) : null}
    </>
  )
}

if (typeof document !== 'undefined') {
  const mount = document.createElement('div')
  mount.id = 'plan-selector-root'
  document.body.append(mount)
  createRoot(mount).render(<PlanSelector />)
}
