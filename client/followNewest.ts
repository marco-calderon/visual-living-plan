import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'

/** Less than this from the bottom still counts as being at the bottom. */
const BOTTOM_SLACK_PX = 24
/** Space kept above a reply that the list scrolls up to. */
const REPLY_MARGIN_PX = 12

function atBottom(list: HTMLElement): boolean {
  return list.scrollHeight - list.clientHeight - list.scrollTop <= BOTTOM_SLACK_PX
}

/** Distance from the top of the list's content. Unlike a client rect, an opening scale does not change it. */
function offsetInList(list: HTMLElement, element: HTMLElement): number {
  let top = 0
  let node: Element | null = element
  while (node instanceof HTMLElement && node !== list) {
    top += node.offsetTop
    node = node.offsetParent
  }
  return top
}

/** The message at the top of what the person is reading, and how far it is from the top edge. */
type ReadingSpot = { message: HTMLElement; gap: number }

function readingSpot(list: HTMLElement): ReadingSpot | null {
  for (const message of list.querySelectorAll<HTMLElement>('.plan-message')) {
    const top = offsetInList(list, message)
    if (top + message.offsetHeight > list.scrollTop) return { message, gap: top - list.scrollTop }
  }
  return null
}

export type FollowNewestOptions = {
  open: boolean
  /** The reply that opened the list. Only the value it opens with counts. */
  replyId: string | null
}

/**
 * Keeps a message list, oldest first, on its newest message. It opens there and stays there as
 * messages arrive. When a reply opened it, it goes no further down than keeps that reply in view.
 * Once the person scrolls up, the message they are reading keeps its place instead. The returned
 * function brings the list back down for a message the person is sending.
 *
 * The list must be a positioned element with `overflow-anchor: none`: Safari has no scroll
 * anchoring, so the place is kept here for every browser.
 */
export function useFollowNewest(listRef: RefObject<HTMLElement | null>, { open, replyId }: FollowNewestOptions): () => void {
  const following = useRef(true)
  /** The opening reply, until the person scrolls or sends. The device copy repaints in steps, so it can come and go. */
  const held = useRef<string | null>(null)
  /** Where this hook last put the list, to tell its own scroll events from the person's. */
  const placed = useRef(0)
  const height = useRef(0)
  const spot = useRef<ReadingSpot | null>(null)
  const openingReply = useRef(replyId)
  openingReply.current = replyId

  function place(list: HTMLElement): void {
    if (following.current) {
      list.scrollTop = list.scrollHeight
      const reply = held.current && list.querySelector<HTMLElement>(`[data-reply-id="${CSS.escape(held.current)}"]`)
      const top = reply ? offsetInList(list, reply) - REPLY_MARGIN_PX : list.scrollTop
      if (top < list.scrollTop) list.scrollTop = top
    } else if (spot.current && list.contains(spot.current.message)) {
      const top = offsetInList(list, spot.current.message) - spot.current.gap
      if (top !== list.scrollTop) list.scrollTop = top
    }
    placed.current = list.scrollTop
    spot.current = readingSpot(list)
  }

  useLayoutEffect(() => {
    const list = listRef.current
    if (!open || !list) return
    following.current = true
    held.current = openingReply.current
    height.current = list.clientHeight
    const onScroll = () => {
      // Its own scroll, or the list just changed height and the observer below has not put it back yet.
      if (list.scrollTop === placed.current || list.clientHeight !== height.current) return
      held.current = null
      following.current = atBottom(list)
      placed.current = list.scrollTop
      spot.current = readingSpot(list)
    }
    list.addEventListener('scroll', onScroll, { passive: true })
    // A phone keyboard or a growing text field makes the list shorter without a scroll event.
    const resized = new ResizeObserver(() => {
      height.current = list.clientHeight
      place(list)
    })
    resized.observe(list)
    return () => {
      list.removeEventListener('scroll', onScroll)
      resized.disconnect()
    }
  }, [listRef, open])

  // After every render, because a message, a reply, or a status can each change the height.
  useLayoutEffect(() => {
    if (open && listRef.current) place(listRef.current)
  })

  return () => {
    following.current = true
    held.current = null
    if (listRef.current) place(listRef.current)
  }
}
