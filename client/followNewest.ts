import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'

/** Less than this from the bottom still counts as being at the bottom. */
const BOTTOM_SLACK_PX = 24
/** Space kept above a reply that the list scrolls up to. */
const REPLY_MARGIN_PX = 12

function toBottom(list: HTMLElement): void {
  list.scrollTop = list.scrollHeight
}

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

/** Show the newest message, or go up just far enough to show the reply that opened the list. */
function showNewest(list: HTMLElement, replyId: string | null): void {
  toBottom(list)
  if (!replyId) return
  const reply = list.querySelector<HTMLElement>(`[data-reply-id="${CSS.escape(replyId)}"]`)
  if (!reply) return
  const top = offsetInList(list, reply) - REPLY_MARGIN_PX
  if (top < list.scrollTop) list.scrollTop = top
}

export type FollowNewestOptions = {
  open: boolean
  /** The reply that opened the list, read when it opens. */
  replyId: string | null
}

/**
 * Keeps a message list, oldest first, on its newest message. It opens there and stays there as
 * messages arrive, until the person scrolls up. The returned function brings it back down for a
 * message the person is sending. The list must be a positioned element.
 */
export function useFollowNewest(listRef: RefObject<HTMLElement | null>, { open, replyId }: FollowNewestOptions): () => void {
  const following = useRef(true)
  const openingReply = useRef(replyId)
  openingReply.current = replyId

  useLayoutEffect(() => {
    const list = listRef.current
    if (!open || !list) return
    showNewest(list, openingReply.current)
    following.current = atBottom(list)
    const onScroll = () => {
      following.current = atBottom(list)
    }
    list.addEventListener('scroll', onScroll, { passive: true })
    // A phone keyboard or a growing text field makes the list shorter without a scroll event.
    const resized = new ResizeObserver(() => {
      if (following.current) toBottom(list)
    })
    resized.observe(list)
    return () => {
      list.removeEventListener('scroll', onScroll)
      resized.disconnect()
    }
  }, [listRef, open])

  // After every render, because a message, a reply, or a status can each change the height.
  useLayoutEffect(() => {
    const list = listRef.current
    if (open && list && following.current) toBottom(list)
  })

  return () => {
    following.current = true
    const list = listRef.current
    if (list) toBottom(list)
  }
}
