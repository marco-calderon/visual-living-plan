/**
 * Web Push with no third-party sender: message encryption (RFC 8291, aes128gcm) and VAPID
 * authorization (RFC 8292), with WebCrypto only, so it runs on the Worker and in Bun.
 *
 * The host holds its own VAPID key. The push service (Apple, Google, Mozilla) sees only
 * ciphertext. This mirrors Decision Deck's `WebPush.swift`.
 */

/** A browser's push subscription (`PushSubscription.toJSON()` in the page). Keys are base64url. */
export type PushSubscriptionKeys = {
  endpoint: string
  /** The browser's P-256 public key, uncompressed (65 bytes). */
  p256dh: string
  /** The browser's 16-byte authentication secret. */
  auth: string
}

/** What a push shows. The service worker reads it. */
export type PushNotice = {
  title: string
  body: string
  /** Groups notices: a newer one with the same tag replaces the last. */
  tag: string
  /** Path opened by a tap, on the host's own origin. */
  url: string
}

/** The host's VAPID key pair. `privateJwk` stays on the host. `publicKey` is base64url, uncompressed. */
export type VapidKeys = { privateJwk: JsonWebKey; publicKey: string }

/** The record size in the aes128gcm header. A push is one record. */
const RECORD_SIZE = 4096
/** Push services accept at most 4096 bytes of payload. Keep notices well under. */
export const MAX_PLAINTEXT = 3000

const encoder = new TextEncoder()

export function base64url(bytes: Uint8Array | ArrayBuffer): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  for (const byte of view) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const normal = text.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normal + '='.repeat((4 - (normal.length % 4)) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

/** HKDF-SHA-256 with WebCrypto. */
async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8)
  return new Uint8Array(bits)
}

/** A P-256 public key as JWK, from its 65-byte uncompressed form. */
function publicJwk(raw: Uint8Array): JsonWebKey {
  if (raw.length !== 65 || raw[0] !== 4) throw new Error('Not an uncompressed P-256 key')
  return { kty: 'EC', crv: 'P-256', x: base64url(raw.slice(1, 33)), y: base64url(raw.slice(33, 65)), ext: true }
}

/** A sender key pair for one message. Random unless a test passes one. */
export type SenderKey = { privateKey: CryptoKey; publicRaw: Uint8Array<ArrayBuffer> }

export async function newSenderKey(): Promise<SenderKey> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  return { privateKey: pair.privateKey, publicRaw }
}

/** A sender key from its private scalar and public point, both base64url. For the RFC test vector. */
export async function senderKeyFrom(privateD: string, publicRaw: string): Promise<SenderKey> {
  const raw = fromBase64url(publicRaw)
  const privateKey = await crypto.subtle.importKey('jwk', { ...publicJwk(raw), d: privateD }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])
  return { privateKey, publicRaw: raw }
}

/** Encrypts one push message for one subscription (RFC 8291). */
export async function encryptPush(
  plaintext: Uint8Array,
  subscription: Pick<PushSubscriptionKeys, 'p256dh' | 'auth'>,
  options: { salt?: Uint8Array<ArrayBuffer>; senderKey?: SenderKey } = {},
): Promise<Uint8Array<ArrayBuffer>> {
  const uaPublic = fromBase64url(subscription.p256dh)
  const authSecret = fromBase64url(subscription.auth)
  if (authSecret.length !== 16) throw new Error('Bad subscription: auth must be 16 bytes')
  const uaKey = await crypto.subtle.importKey('jwk', publicJwk(uaPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const salt = options.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const sender = options.senderKey ?? (await newSenderKey())

  // IKM = HKDF(salt: auth_secret, ikm: ECDH secret, info: "WebPush: info" 0x00 ua_public as_public)
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, sender.privateKey, 256))
  const keyInfo = concat(encoder.encode('WebPush: info'), new Uint8Array([0]), uaPublic, sender.publicRaw)
  const ikm = await hkdf(authSecret, shared, keyInfo, 32)
  const cek = await hkdf(salt, ikm, concat(encoder.encode('Content-Encoding: aes128gcm'), new Uint8Array([0])), 16)
  const nonce = await hkdf(salt, ikm, concat(encoder.encode('Content-Encoding: nonce'), new Uint8Array([0])), 12)

  // One record: the plaintext and the delimiter 0x02 (last record), no padding.
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, concat(plaintext, new Uint8Array([2]))))

  const header = new Uint8Array(16 + 4 + 1)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, RECORD_SIZE)
  header[20] = sender.publicRaw.length
  return concat(header, sender.publicRaw, sealed)
}

/** A new VAPID key pair for a host. */
export async function newVapidKeys(): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
  const privateJwk = (await crypto.subtle.exportKey('jwk', pair.privateKey)) as JsonWebKey
  const publicKey = base64url(await crypto.subtle.exportKey('raw', pair.publicKey))
  return { privateJwk, publicKey }
}

/** The `Authorization` header value: `vapid t=<JWT>, k=<public key>`. The JWT is ES256, for the endpoint's origin. */
export async function vapidAuthorization(
  endpoint: string,
  keys: VapidKeys,
  subject: string,
  expires: number = Math.floor(Date.now() / 1000) + 12 * 3600,
): Promise<string> {
  const audience = new URL(endpoint).origin
  const header = base64url(encoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = base64url(encoder.encode(JSON.stringify({ aud: audience, exp: expires, sub: subject })))
  const input = `${header}.${claims}`
  const key = await crypto.subtle.importKey('jwk', keys.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  // WebCrypto's ECDSA signature is already r || s, the form a JWT wants.
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(input))
  return `vapid t=${input}.${base64url(signature)}, k=${keys.publicKey}`
}

/** The request to the push service. Send it with `fetch`. */
export async function pushRequest(
  notice: PushNotice,
  subscription: PushSubscriptionKeys,
  keys: VapidKeys,
  subject: string,
  ttlSeconds = 3600,
): Promise<Request> {
  const url = new URL(subscription.endpoint)
  if (url.protocol !== 'https:') throw new Error('Push endpoints must be https')
  let plaintext = encoder.encode(JSON.stringify(notice))
  if (plaintext.length > MAX_PLAINTEXT) {
    plaintext = encoder.encode(JSON.stringify({ ...notice, body: notice.body.slice(0, 200) }))
  }
  const body = await encryptPush(plaintext, subscription)
  return new Request(url.href, {
    method: 'POST',
    body,
    headers: {
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: String(ttlSeconds),
      urgency: 'high',
      authorization: await vapidAuthorization(url.href, keys, subject),
    },
  })
}

/** A subscription that the push service reports as gone. Remove it. */
export function subscriptionGone(status: number): boolean {
  return status === 404 || status === 410
}

/** Checks a subscription a page sent before it is stored. */
export function parseSubscription(value: unknown): PushSubscriptionKeys | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Record<string, unknown>
  const keys = (record.keys && typeof record.keys === 'object' ? record.keys : record) as Record<string, unknown>
  const endpoint = record.endpoint
  const p256dh = keys.p256dh
  const auth = keys.auth
  if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof auth !== 'string') return null
  if (endpoint.length > 2048 || p256dh.length > 200 || auth.length > 100) return null
  try {
    if (new URL(endpoint).protocol !== 'https:') return null
    if (fromBase64url(p256dh).length !== 65 || fromBase64url(auth).length !== 16) return null
  } catch {
    return null
  }
  return { endpoint, p256dh, auth }
}
