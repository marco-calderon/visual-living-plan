import { Database } from 'bun:sqlite'
import { describe, expect, test } from 'bun:test'
import { pushNoticesFor } from '../src/host/pushNotices.ts'
import {
  MAX_SUBSCRIPTIONS_PER_ACCOUNT,
  deletePushSubscription,
  hasPushSubscription,
  hostVapidKeys,
  listPushSubscriptions,
  pushToAccount,
  savePushSubscription,
} from '../src/host/pushStore.ts'
import { noticeFromPush, openNoticeTarget, safePath } from '../src/pushWorker.ts'
import { base64url } from '../src/webPush.ts'

function d1(sqlite = new Database(':memory:')): D1Database {
  const statementFor = (sql: string) => {
    const statement = sqlite.prepare(sql)
    const run = (...values: unknown[]) => ({
      async first<T>() {
        return (statement.get(...(values as never[])) as T | null) ?? null
      },
      async all<T>() {
        return { results: statement.all(...(values as never[])) as T[] }
      },
      async run() {
        statement.run(...(values as never[]))
        return { success: true }
      },
    })
    return { ...run(), bind: (...values: unknown[]) => run(...values) }
  }
  return { prepare: (sql: string) => statementFor(sql) } as unknown as D1Database
}

async function browserSubscription(endpoint: string) {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair
  return {
    endpoint,
    p256dh: base64url(await crypto.subtle.exportKey('raw', pair.publicKey)),
    auth: base64url(crypto.getRandomValues(new Uint8Array(16))),
  }
}

describe('push notices', () => {
  const mode = (value: string) => ({ event: 'mode', data: { mode: value, iteration: 2, review: null } })

  test('a plan entering review notifies once', () => {
    expect(pushNoticesFor({ planId: 'plan_12345', title: 'Rate limit', trigger: 'review', outbound: [mode('review')] })).toEqual([
      { title: 'Rate limit', body: 'Ready for your review.', tag: 'plan_12345:review', url: '/plans/plan_12345' },
    ])
    expect(pushNoticesFor({ planId: 'plan_12345', title: 'Rate limit', trigger: 'review', outbound: [mode('watch')] })).toEqual([])
    expect(pushNoticesFor({ planId: 'plan_12345', title: 'Rate limit', trigger: 'review', outbound: [] })).toEqual([])
  })

  test('a reply carries the clipped reply text', () => {
    const comment = { id: 'c1', text: 'Why 10?', replies: [{ text: 'Because\n the upstream allows ' + 'x'.repeat(300) }] }
    const [notice] = pushNoticesFor({ planId: 'plan_12345', title: '', trigger: 'reply', outbound: [{ event: 'comment', data: comment }] })
    expect(notice?.title).toBe('Living Plan')
    expect(notice?.body.startsWith('Agent replied: Because the upstream allows')).toBe(true)
    expect(notice?.body.length).toBeLessThanOrEqual('Agent replied: '.length + 140)
    expect(notice?.tag).toBe('plan_12345:comment:c1')
  })

  test('an addressed comment quotes the comment', () => {
    const [notice] = pushNoticesFor({
      planId: 'plan_12345',
      title: 'Plan',
      trigger: 'addressed',
      outbound: [{ event: 'comment', data: { id: 'c1', text: 'Rename the flag' } }],
    })
    expect(notice?.body).toBe('Addressed: Rename the flag')
  })
})

describe('push store', () => {
  test('makes the VAPID key once and keeps it', async () => {
    const db = d1()
    expect(await hostVapidKeys(db)).toBeNull()
    const first = await hostVapidKeys(db, 'https://plan.example')
    const second = await hostVapidKeys(db, 'https://other.example')
    expect(first?.publicKey).toBe(second?.publicKey)
    expect(second?.subject).toBe('https://plan.example')
  })

  test('keeps subscriptions per account and moves one that signs in elsewhere', async () => {
    const db = d1()
    const one = await browserSubscription('https://push.example.com/one')
    await savePushSubscription(db, 'u1', one)
    expect(await hasPushSubscription(db, 'u1', one.endpoint)).toBe(true)
    await savePushSubscription(db, 'u2', one)
    expect(await hasPushSubscription(db, 'u1', one.endpoint)).toBe(false)
    expect((await listPushSubscriptions(db, 'u2')).map((row) => row.endpoint)).toEqual([one.endpoint])
    await deletePushSubscription(db, 'u2', one.endpoint)
    expect(await listPushSubscriptions(db, 'u2')).toEqual([])
  })

  test('caps the browsers on one account', async () => {
    const db = d1()
    const subscription = await browserSubscription('https://push.example.com/x')
    for (let i = 0; i < MAX_SUBSCRIPTIONS_PER_ACCOUNT + 3; i++) {
      await savePushSubscription(db, 'u1', { ...subscription, endpoint: `https://push.example.com/${i}` })
    }
    expect((await listPushSubscriptions(db, 'u1')).length).toBe(MAX_SUBSCRIPTIONS_PER_ACCOUNT)
  })

  test('sends to every browser and drops one the push service says is gone', async () => {
    const db = d1()
    await hostVapidKeys(db, 'https://plan.example')
    await savePushSubscription(db, 'u1', await browserSubscription('https://push.example.com/live'))
    await savePushSubscription(db, 'u1', await browserSubscription('https://push.example.com/gone'))
    const seen: string[] = []
    const result = await pushToAccount(db, 'u1', { title: 't', body: 'b', tag: 'x', url: '/dashboard' }, async (request) => {
      seen.push(request.url)
      expect(request.headers.get('authorization')).toContain('vapid t=')
      return new Response(null, { status: request.url.endsWith('/gone') ? 410 : 201 })
    })
    expect(result).toEqual({ sent: 1, removed: 1, failed: 0 })
    expect(seen.sort()).toEqual(['https://push.example.com/gone', 'https://push.example.com/live'])
    expect((await listPushSubscriptions(db, 'u1')).map((row) => row.endpoint)).toEqual(['https://push.example.com/live'])
  })

  test('sends nothing before the host has a key', async () => {
    const db = d1()
    await savePushSubscription(db, 'u1', await browserSubscription('https://push.example.com/a'))
    const result = await pushToAccount(db, 'u1', { title: 't', body: 'b', tag: 'x', url: '/' }, async () => {
      throw new Error('no send')
    })
    expect(result).toEqual({ sent: 0, removed: 0, failed: 0 })
  })
})

describe('push in the shell worker', () => {
  test('reads the notice and keeps a tap on this origin', () => {
    const notice = noticeFromPush({ json: () => ({ title: 'Plan', body: 'Ready', tag: 'p:review', url: '/plans/p' }), text: () => '' })
    expect(notice.title).toBe('Plan')
    expect(notice.options.data.url).toBe('/plans/p')
    expect(noticeFromPush({ json: () => ({ url: 'https://evil.example' }), text: () => '' }).options.data.url).toBe('/dashboard')
    expect(safePath('//evil.example/x')).toBe('/dashboard')
    const plain = noticeFromPush({ json: () => { throw new Error('not json') }, text: () => 'hello' })
    expect(plain.options.body).toBe('hello')
    expect(noticeFromPush(null).title).toBe('Living Plan')
  })

  test('focuses a window on the plan, or moves one there, or opens one', async () => {
    const calls: string[] = []
    const windowAt = (url: string) => ({
      url,
      focus: async () => calls.push(`focus ${url}`),
      navigate: async (to: string) => calls.push(`navigate ${to}`),
    })
    const clients = (list: ReturnType<typeof windowAt>[]) => ({
      matchAll: async () => list,
      openWindow: async (url: string) => calls.push(`open ${url}`),
    })
    await openNoticeTarget('/plans/p', 'https://plan.example', clients([windowAt('https://plan.example/dashboard'), windowAt('https://plan.example/plans/p')]))
    await openNoticeTarget('/plans/q', 'https://plan.example', clients([windowAt('https://plan.example/dashboard')]))
    await openNoticeTarget('/plans/r', 'https://plan.example', clients([]))
    expect(calls).toEqual([
      'focus https://plan.example/plans/p',
      'navigate https://plan.example/plans/q',
      'focus https://plan.example/dashboard',
      'open https://plan.example/plans/r',
    ])
  })
})
