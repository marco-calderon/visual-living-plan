/**
 * The page's side of Web Push on the hosted app ([ADR 0046](../docs/architecture/decisions/0046-web-push.md)).
 * The page subscribes this browser with the host's VAPID key and hands the subscription to the host.
 * Ported from Decision Deck's `web/src/push.ts`.
 */
import { fromBase64url } from './webPush'

export type PushSupport = 'supported' | 'needs-install' | 'unsupported'

type NavigatorLike = { userAgent: string; platform?: string; maxTouchPoints?: number; standalone?: boolean }

export function isIOS(nav: NavigatorLike = navigator): boolean {
  return /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1)
}

export function isStandalone(): boolean {
  return matchMedia('(display-mode: standalone)').matches || (navigator as NavigatorLike).standalone === true
}

/** iOS and iPadOS allow push only in the app added to the Home Screen. */
export function pushSupport(): PushSupport {
  if (typeof window === 'undefined') return 'unsupported'
  const capable = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
  if (capable) return 'supported'
  return isIOS() && !isStandalone() ? 'needs-install' : 'unsupported'
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== 'supported') return null
  const registration = await navigator.serviceWorker.getRegistration()
  return (await registration?.pushManager.getSubscription()) ?? null
}

type PushState = { publicKey: string | null; subscribed: boolean }

export async function readPushState(endpoint?: string): Promise<PushState> {
  const query = endpoint ? `?endpoint=${encodeURIComponent(endpoint)}` : ''
  const response = await fetch(`/api/account/push${query}`, { cache: 'no-store', credentials: 'include' })
  if (!response.ok) throw new Error(response.status === 401 ? 'Sign in to turn on notifications.' : 'Could not read notifications.')
  return (await response.json()) as PushState
}

/** Asks for permission and subscribes with the host's key. Call it from a tap: iOS asks only then. */
export async function enablePush(): Promise<PushSubscription> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('Notifications are blocked for this app. Allow them in the browser or system settings.')
  const { publicKey } = await readPushState()
  if (!publicKey) throw new Error('This host has no push key.')
  const registration = await navigator.serviceWorker.ready
  const key = fromBase64url(publicKey)
  const existing = await registration.pushManager.getSubscription()
  // A subscription made with another key cannot receive this host's pushes.
  if (existing && !sameKey(existing.options.applicationServerKey, key)) await existing.unsubscribe()
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  const response = await fetch('/api/account/push', {
    method: 'PUT',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(subscription.toJSON()),
  })
  if (!response.ok) throw new Error('Could not save this browser on your account.')
  return subscription
}

export async function disablePush(): Promise<void> {
  const subscription = await currentSubscription()
  if (!subscription) return
  await fetch('/api/account/push', {
    method: 'DELETE',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  }).catch(() => undefined)
  await subscription.unsubscribe()
}

export async function sendTestPush(): Promise<{ sent: number; removed: number; failed: number }> {
  const response = await fetch('/api/account/push/test', { method: 'POST', credentials: 'include' })
  if (!response.ok) throw new Error('Could not send a test notification.')
  return (await response.json()) as { sent: number; removed: number; failed: number }
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false
  const left = new Uint8Array(a)
  return left.length === b.length && left.every((byte, i) => byte === b[i])
}
