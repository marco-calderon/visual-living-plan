/**
 * The shell worker's side of Web Push ([ADR 0046](../docs/architecture/decisions/0046-web-push.md)).
 * The browser decrypts each push. Every push shows a notification: iOS stops a subscription whose
 * pushes show none. A tap focuses an open window on the plan, or opens one.
 */

export type ShownNotice = {
  title: string
  options: { body: string; tag: string; icon: string; badge: string; data: { url: string } }
}

const ICON = '/icons/pwa-192x192.png'

/** What a push shows, from its decrypted payload. A payload that is not JSON shows as text. */
export function noticeFromPush(payload: { json(): unknown; text(): string } | null | undefined): ShownNotice {
  let data: Record<string, unknown> = {}
  try {
    const parsed = payload ? payload.json() : {}
    if (parsed && typeof parsed === 'object') data = parsed as Record<string, unknown>
  } catch {
    data = { body: payload ? payload.text() : '' }
  }
  const text = (value: unknown, fallback: string) => (typeof value === 'string' && value.trim() ? value : fallback)
  return {
    title: text(data.title, 'Living Plan'),
    options: {
      body: text(data.body, 'An agent needs you.'),
      tag: text(data.tag, 'living-plan'),
      icon: ICON,
      badge: ICON,
      data: { url: safePath(data.url) },
    },
  }
}

/** Only a path on this origin. A push can never send the app somewhere else. */
export function safePath(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/dashboard'
  return value
}

type WindowClient = { url: string; focus(): Promise<unknown>; navigate?(url: string): Promise<unknown> }

/** Focuses a window already on the target, else the first window moved there, else a new window. */
export async function openNoticeTarget(
  path: string,
  origin: string,
  clients: { matchAll(options: { type: 'window'; includeUncontrolled: boolean }): Promise<readonly WindowClient[]>; openWindow(url: string): Promise<unknown> },
): Promise<unknown> {
  const target = new URL(safePath(path), origin).href
  const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true })
  const same = windows.find((client) => client.url.split('#')[0] === target)
  if (same) return same.focus()
  const first = windows[0]
  if (first?.navigate) {
    await first.navigate(target)
    return first.focus()
  }
  return clients.openWindow(target)
}
