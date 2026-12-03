import {
  ACCESS_TOKEN_SECONDS,
  REFRESH_TOKEN_SECONDS,
  accessTokenSecret,
  newClientId,
  parseRedirectUris,
  refreshTokenSecret,
  sha256Hex,
  type IssuedCode,
  type IssuedTokens,
  type OAuthClient,
  type OAuthStore,
  type PendingConsent,
} from '../mcp/oauthCore'

/** A registration no agent ever signed in with is dropped after a day. */
const UNUSED_CLIENT_MS = 24 * 60 * 60 * 1000
/** Unused registrations kept at most, so open registration cannot fill the database. */
const MAX_UNUSED_CLIENTS = 2000
/** Consent pages one account can have waiting at once. */
const MAX_PENDING_PER_ACCOUNT = 20

export const MCP_OAUTH_TABLES_SQL = [
  `CREATE TABLE IF NOT EXISTS mcp_oauth_clients (
    client_id TEXT PRIMARY KEY,
    client_name TEXT NOT NULL,
    redirect_uris TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS mcp_oauth_tokens (
    token_hash TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
    client_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS mcp_oauth_tokens_user ON mcp_oauth_tokens (user_id, client_id)`,
  `CREATE TABLE IF NOT EXISTS mcp_oauth_pending (
    key_hash TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('consent', 'code')),
    user_id TEXT NOT NULL,
    data TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
]

const ensured = new WeakSet<object>()

/** Workers Builds does not run D1 migrations, so the tables are made on first use, once per isolate. */
export async function ensureMcpOAuthTables(db: D1Database): Promise<void> {
  if (ensured.has(db)) return
  for (const sql of MCP_OAUTH_TABLES_SQL) await db.prepare(sql).run()
  ensured.add(db)
}

type ClientRow = { client_id: string; client_name: string; redirect_uris: string; created_at: number }

function toClient(row: ClientRow): OAuthClient {
  return {
    clientId: row.client_id,
    clientName: row.client_name,
    redirectUris: parseRedirectUris(row.redirect_uris),
    createdAt: Number(row.created_at),
  }
}

export type AccountAgent = { clientId: string; clientName: string; lastIssuedAt: number }

/** The D1 store also lists and signs out one account's agents for the account page. */
export type HostedOAuthStore = OAuthStore & {
  listAgents(userId: string, now: number): Promise<AccountAgent[]>
  /** Sign one agent, or every agent, out of an account. Returns how many agents lost access. */
  revokeAgents(userId: string, clientId?: string): Promise<number>
}

/**
 * Clients, token hashes, consent pages, and codes for the hosted MCP server, in D1. Every token
 * belongs to one account. A Worker isolate can take an answer to a consent page another one showed.
 */
export function hostedOAuthStore(db: D1Database): HostedOAuthStore {
  const ready = () => ensureMcpOAuthTables(db)

  async function issueTokens(clientId: string, subject: string | null, now: number): Promise<IssuedTokens> {
    if (!subject) throw new Error('A hosted token needs an account.')
    await ready()
    const accessToken = accessTokenSecret()
    const refreshToken = refreshTokenSecret()
    const [accessHash, refreshHash] = await Promise.all([sha256Hex(accessToken), sha256Hex(refreshToken)])
    const insert = `INSERT INTO mcp_oauth_tokens (token_hash, kind, client_id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?)`
    await db.batch([
      db.prepare(insert).bind(accessHash, 'access', clientId, subject, now + ACCESS_TOKEN_SECONDS * 1000, now),
      db.prepare(insert).bind(refreshHash, 'refresh', clientId, subject, now + REFRESH_TOKEN_SECONDS * 1000, now),
    ])
    return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_SECONDS }
  }

  async function savePendingRow(kind: 'consent' | 'code', key: string, userId: string, data: unknown, expiresAt: number): Promise<void> {
    await db
      .prepare(`INSERT INTO mcp_oauth_pending (key_hash, kind, user_id, data, expires_at) VALUES (?, ?, ?, ?, ?)`)
      .bind(await sha256Hex(key), kind, userId, JSON.stringify(data), expiresAt)
      .run()
  }

  /** Read and delete in one go: a second reader gets nothing. */
  async function takePendingRow<T>(kind: 'consent' | 'code', key: string, now: number): Promise<T | null> {
    if (!key) return null
    await ready()
    const row = await db
      .prepare(`DELETE FROM mcp_oauth_pending WHERE key_hash = ? AND kind = ? RETURNING data, expires_at`)
      .bind(await sha256Hex(key), kind)
      .first<{ data: string; expires_at: number }>()
    if (!row || Number(row.expires_at) <= now) return null
    try {
      return JSON.parse(row.data) as T
    } catch {
      return null
    }
  }

  return {
    async registerClient(input, now) {
      await ready()
      await db.batch([
        db.prepare(`DELETE FROM mcp_oauth_tokens WHERE expires_at <= ?`).bind(now),
        db.prepare(`DELETE FROM mcp_oauth_pending WHERE expires_at <= ?`).bind(now),
        db
          .prepare(
            `DELETE FROM mcp_oauth_clients WHERE created_at <= ? AND client_id NOT IN (SELECT DISTINCT client_id FROM mcp_oauth_tokens)`,
          )
          .bind(now - UNUSED_CLIENT_MS),
        db
          .prepare(
            `DELETE FROM mcp_oauth_clients WHERE client_id IN (
               SELECT client_id FROM mcp_oauth_clients
               WHERE client_id NOT IN (SELECT DISTINCT client_id FROM mcp_oauth_tokens)
               ORDER BY created_at DESC LIMIT -1 OFFSET ?
             )`,
          )
          .bind(MAX_UNUSED_CLIENTS - 1),
      ])
      const client: OAuthClient = {
        clientId: newClientId(),
        clientName: input.clientName,
        redirectUris: input.redirectUris,
        createdAt: now,
      }
      await db
        .prepare(`INSERT INTO mcp_oauth_clients (client_id, client_name, redirect_uris, created_at) VALUES (?, ?, ?, ?)`)
        .bind(client.clientId, client.clientName, JSON.stringify(client.redirectUris), client.createdAt)
        .run()
      return client
    },
    async getClient(clientId) {
      if (!clientId) return null
      await ready()
      const row = await db.prepare(`SELECT * FROM mcp_oauth_clients WHERE client_id = ?`).bind(clientId).first<ClientRow>()
      return row ? toClient(row) : null
    },
    issueTokens,
    async refreshTokens(clientId, refreshToken, now) {
      if (!refreshToken) return null
      await ready()
      const row = await db
        .prepare(
          `DELETE FROM mcp_oauth_tokens WHERE token_hash = ? AND kind = 'refresh' AND client_id = ? RETURNING user_id, expires_at`,
        )
        .bind(await sha256Hex(refreshToken), clientId)
        .first<{ user_id: string; expires_at: number }>()
      if (!row || Number(row.expires_at) <= now) return null
      return issueTokens(clientId, row.user_id, now)
    },
    async verifyAccessToken(token, now) {
      if (!token) return null
      await ready()
      const row = await db
        .prepare(`SELECT client_id, user_id, expires_at FROM mcp_oauth_tokens WHERE token_hash = ? AND kind = 'access'`)
        .bind(await sha256Hex(token))
        .first<{ client_id: string; user_id: string; expires_at: number }>()
      if (!row || Number(row.expires_at) <= now) return null
      return { clientId: row.client_id, subject: row.user_id, expiresAt: Number(row.expires_at) }
    },
    async revokeToken(token) {
      if (!token) return
      await ready()
      await db.prepare(`DELETE FROM mcp_oauth_tokens WHERE token_hash = ?`).bind(await sha256Hex(token)).run()
    },
    async savePending(id, consent: PendingConsent, now) {
      if (!consent.subject) return false
      await ready()
      const waiting = await db
        .prepare(`SELECT COUNT(*) AS n FROM mcp_oauth_pending WHERE user_id = ? AND kind = 'consent' AND expires_at > ?`)
        .bind(consent.subject, now)
        .first<{ n: number }>()
      if (Number(waiting?.n ?? 0) >= MAX_PENDING_PER_ACCOUNT) return false
      await savePendingRow('consent', id, consent.subject, consent, consent.expiresAt)
      return true
    },
    takePending: (id, now) => takePendingRow<PendingConsent>('consent', id, now),
    async saveCode(code, issued: IssuedCode) {
      if (!issued.subject) throw new Error('A hosted code needs an account.')
      await ready()
      await savePendingRow('code', code, issued.subject, issued, issued.expiresAt)
    },
    takeCode: (code, now) => takePendingRow<IssuedCode>('code', code, now),
    async listAgents(userId, now) {
      await ready()
      const listed = await db
        .prepare(
          `SELECT c.client_id, c.client_name, MAX(t.created_at) AS last_issued_at
           FROM mcp_oauth_tokens t JOIN mcp_oauth_clients c ON c.client_id = t.client_id
           WHERE t.user_id = ? AND t.expires_at > ?
           GROUP BY c.client_id, c.client_name ORDER BY last_issued_at DESC`,
        )
        .bind(userId, now)
        .all<{ client_id: string; client_name: string; last_issued_at: number }>()
      return (listed.results ?? []).map((row) => ({
        clientId: row.client_id,
        clientName: row.client_name,
        lastIssuedAt: Number(row.last_issued_at),
      }))
    },
    async revokeAgents(userId, clientId) {
      await ready()
      const counted = await db
        .prepare(
          clientId
            ? `SELECT COUNT(DISTINCT client_id) AS n FROM mcp_oauth_tokens WHERE user_id = ? AND client_id = ?`
            : `SELECT COUNT(DISTINCT client_id) AS n FROM mcp_oauth_tokens WHERE user_id = ?`,
        )
        .bind(...(clientId ? [userId, clientId] : [userId]))
        .first<{ n: number }>()
      await db
        .prepare(
          clientId
            ? `DELETE FROM mcp_oauth_tokens WHERE user_id = ? AND client_id = ?`
            : `DELETE FROM mcp_oauth_tokens WHERE user_id = ?`,
        )
        .bind(...(clientId ? [userId, clientId] : [userId]))
        .run()
      return Number(counted?.n ?? 0)
    },
  }
}
