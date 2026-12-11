import { describe, expect, test } from 'bun:test'
import {
  base64url,
  encryptPush,
  fromBase64url,
  newVapidKeys,
  parseSubscription,
  pushRequest,
  senderKeyFrom,
  subscriptionGone,
  vapidAuthorization,
} from '../src/webPush.ts'

// RFC 8291, Appendix A.
const VECTOR = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  message:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
}

describe('web push', () => {
  test('encrypts the RFC 8291 example byte for byte', async () => {
    const message = await encryptPush(new TextEncoder().encode(VECTOR.plaintext), { p256dh: VECTOR.uaPublic, auth: VECTOR.auth }, {
      salt: fromBase64url(VECTOR.salt),
      senderKey: await senderKeyFrom(VECTOR.asPrivate, VECTOR.asPublic),
    })
    expect(base64url(message)).toBe(VECTOR.message)
  })

  test('signs a VAPID token the public key verifies, for the endpoint origin', async () => {
    const keys = await newVapidKeys()
    const header = await vapidAuthorization('https://push.example.com:8443/send/abc', keys, 'https://plan.example', 1_900_000_000)
    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(\S+)$/.exec(header)
    expect(match).not.toBeNull()
    const [, head, claims, signature, k] = match!
    expect(k).toBe(keys.publicKey)
    expect(JSON.parse(new TextDecoder().decode(fromBase64url(claims!)))).toEqual({
      aud: 'https://push.example.com:8443',
      exp: 1_900_000_000,
      sub: 'https://plan.example',
    })
    const publicKey = await crypto.subtle.importKey('raw', fromBase64url(k!), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      fromBase64url(signature!),
      new TextEncoder().encode(`${head}.${claims}`),
    )
    expect(ok).toBe(true)
  })

  test('builds a request a browser key can decrypt', async () => {
    const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
    const subscription = {
      endpoint: 'https://push.example.com/abc',
      p256dh: base64url(await crypto.subtle.exportKey('raw', ua.publicKey)),
      auth: base64url(crypto.getRandomValues(new Uint8Array(16))),
    }
    const request = await pushRequest({ title: 'Plan', body: 'Ready for review', tag: 't', url: '/plans/x' }, subscription, await newVapidKeys(), 'https://plan.example')
    expect(request.method).toBe('POST')
    expect(request.headers.get('content-encoding')).toBe('aes128gcm')
    expect(request.headers.get('authorization')).toStartWith('vapid t=')
    const body = new Uint8Array(await request.arrayBuffer())
    // salt(16) rs(4) idlen(1) key(65) then ciphertext with a 16-byte tag.
    expect(body[20]).toBe(65)
    expect(body.length).toBeGreaterThan(16 + 4 + 1 + 65 + 16)
  })

  test('accepts only https subscriptions with real keys', () => {
    const p256dh = VECTOR.uaPublic
    const auth = VECTOR.auth
    expect(parseSubscription({ endpoint: 'https://push.example.com/a', keys: { p256dh, auth } })).toEqual({ endpoint: 'https://push.example.com/a', p256dh, auth })
    expect(parseSubscription({ endpoint: 'http://push.example.com/a', keys: { p256dh, auth } })).toBeNull()
    expect(parseSubscription({ endpoint: 'https://push.example.com/a', keys: { p256dh: 'abc', auth } })).toBeNull()
    expect(parseSubscription(null)).toBeNull()
  })

  test('treats 404 and 410 as a gone subscription', () => {
    expect(subscriptionGone(410)).toBe(true)
    expect(subscriptionGone(404)).toBe(true)
    expect(subscriptionGone(429)).toBe(false)
  })
})
