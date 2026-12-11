import {
  newVapidKeys,
  pushRequest,
  subscriptionGone,
  type PushNotice,
  type PushSubscriptionKeys,
  type VapidKeys,
} from '../webPush'

/**
 * Web Push on the hosted app ([ADR 0046](../../docs/architecture/decisions/0046-web-push.md)).
 *
 * The host keeps one VAPID key in D1 and each account's browser subscriptions beside it. A plan's
 * Durable Object sends a notice to its owner's subscriptions when the agent needs the person.
 */

export const PUSH_TABLES_SQL = [
  `CREATE TABLE IF NOT EXISTS push_keys (
    id TEXT PRIMARY KEY,
    private_jwk TEXT NOT NULL,
    public_key TEXT NOT NULL,
    subject TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS push_subscriptions_user ON push_subscriptions (user_id)`,
]

/** Browsers one account may subscribe at once. The oldest is dropped past this. */
export const MAX_SUBSCRIPTIONS_PER_ACCOUNT = 20

const ensured = new WeakSet<object>()

/** Workers Builds does not run D1 migrations, so the tables are made on first use, once per isolate. */
export async function ensurePushTables(db: D1Database): Promise<void> {
  if (ensured.has(db)) return
  for (const sql of PUSH_TABLES_SQL) await db.prepare(sql).run()
  ensured.add(db)
}

export type HostVapid = VapidKeys & { subject: string }

/**
 * The host's VAPID key, made the first time a page asks for it. Push services accept a push for a
 * subscription only when it is signed with the key that made it, so the key never changes.
 * `subject` is the contact push services ask for: the host's own origin.
 */
export async function hostVapidKeys(db: D1Database, subject?: string): Promise<HostVapid | null> {
  await ensurePushTables(db)
  const row = await db.prepare(`SELECT private_jwk, public_key, subject FROM push_keys WHERE id = 'vapid'`).first<{
    private_jwk: string
    public_key: string
    subject: string
  }>()
  if (row) return { privateJwk: JSON.parse(row.private_jwk) as JsonWebKey, publicKey: row.public_key, subject: row.subject }
  if (!subject) return null
  const keys = await newVapidKeys()
  // Two first requests can race. The first insert wins and both read it back.
  await db
    .prepare(`INSERT OR IGNORE INTO push_keys (id, private_jwk, public_key, subject, created_at) VALUES ('vapid', ?, ?, ?, ?)`)
    .bind(JSON.stringify(keys.privateJwk), keys.publicKey, subject, Date.now())
    .run()
  return hostVapidKeys(db)
}

export async function savePushSubscription(db: D1Database, userId: string, subscription: PushSubscriptionKeys): Promise<void> {
  await ensurePushTables(db)
  // A browser that signs in to another account moves its subscription with it.
  await db
    .prepare(
      `INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth`,
    )
    .bind(subscription.endpoint, userId, subscription.p256dh, subscription.auth, Date.now())
    .run()
  await db
    .prepare(
      `DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint NOT IN (
        SELECT endpoint FROM push_subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT ?
      )`,
    )
    .bind(userId, userId, MAX_SUBSCRIPTIONS_PER_ACCOUNT)
    .run()
}

export async function deletePushSubscription(db: D1Database, userId: string, endpoint: string): Promise<void> {
  await ensurePushTables(db)
  await db.prepare(`DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?`).bind(userId, endpoint).run()
}

export async function hasPushSubscription(db: D1Database, userId: string, endpoint: string): Promise<boolean> {
  await ensurePushTables(db)
  const row = await db.prepare(`SELECT 1 AS found FROM push_subscriptions WHERE user_id = ? AND endpoint = ?`).bind(userId, endpoint).first()
  return Boolean(row)
}

export async function listPushSubscriptions(db: D1Database, userId: string): Promise<PushSubscriptionKeys[]> {
  await ensurePushTables(db)
  const listed = await db
    .prepare(`SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?`)
    .bind(userId)
    .all<PushSubscriptionKeys>()
  return listed.results ?? []
}

export type PushResult = { sent: number; removed: number; failed: number }

/**
 * Sends one notice to every browser the account subscribed. A subscription the push service
 * reports as gone (404, 410) is removed. Never throws: a push is best effort.
 */
export async function pushToAccount(
  db: D1Database,
  userId: string,
  notice: PushNotice,
  send: (request: Request) => Promise<Response> = (request) => fetch(request),
): Promise<PushResult> {
  const result: PushResult = { sent: 0, removed: 0, failed: 0 }
  try {
    const keys = await hostVapidKeys(db)
    if (!keys) return result
    const subscriptions = await listPushSubscriptions(db, userId)
    await Promise.all(
      subscriptions.map(async (subscription) => {
        try {
          const response = await send(await pushRequest(notice, subscription, keys, keys.subject))
          if (response.ok) result.sent += 1
          else if (subscriptionGone(response.status)) {
            await deletePushSubscription(db, userId, subscription.endpoint)
            result.removed += 1
          } else result.failed += 1
        } catch {
          result.failed += 1
        }
      }),
    )
  } catch {
    // No tables yet, or D1 is unavailable. The page still shows the change when it opens.
  }
  return result
}
