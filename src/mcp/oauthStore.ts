import { createHash, randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { openSqliteStore, type SqliteStore } from '../store/sqlite'

/** The one scope a token carries: drive the plans this service hosts. */
export const MCP_SCOPE = 'plans'
export const ACCESS_TOKEN_SECONDS = 60 * 60
export const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60
/** Registered agents kept at most. The oldest one with no live token goes first. */
const MAX_CLIENTS = 200

export type OAuthClient = {
  clientId: string
  clientName: string
  redirectUris: string[]
  createdAt: number
}

export type IssuedTokens = {
  accessToken: string
  refreshToken: string
  expiresIn: number
}

export type AccessGrant = {
  clientId: string
  expiresAt: number
}

export type GrantSummary = OAuthClient & { lastIssuedAt: number | null; live: boolean }

export type OAuthStore = {
  registerClient(input: { clientName: string; redirectUris: string[] }, now?: number): OAuthClient
  getClient(clientId: string): OAuthClient | null
  issueTokens(clientId: string, now?: number): IssuedTokens
  /** Trade a refresh token for new tokens. The old refresh token stops working. */
  refreshTokens(clientId: string, refreshToken: string, now?: number): IssuedTokens | null
  verifyAccessToken(token: string, now?: number): AccessGrant | null
  revokeToken(token: string): void
  /** Agents that were allowed, newest first. */
  listGrants(now?: number): GrantSummary[]
  /** Drop every token, or one agent's tokens and its registration. Returns how many agents lost access. */
  revoke(clientId?: string): number
  close(): void
}

export function oauthDatabasePath(home: string): string {
  return join(home, 'mcp-oauth.sqlite')
}

/** Tokens are stored as their SHA-256, so a copy of the database cannot be replayed. */
function digest(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function secret(prefix: string): string {
  return `${prefix}${randomBytes(32).toString('base64url')}`
}

type ClientRow = { client_id: string; client_name: string; redirect_uris: string; created_at: number }

function toClient(row: ClientRow): OAuthClient {
  let redirectUris: string[] = []
  try {
    const parsed = JSON.parse(row.redirect_uris) as unknown
    if (Array.isArray(parsed)) redirectUris = parsed.filter((uri): uri is string => typeof uri === 'string')
  } catch {
    redirectUris = []
  }
  return { clientId: row.client_id, clientName: row.client_name, redirectUris, createdAt: row.created_at }
}

export function openOAuthStore(path: string): OAuthStore {
  const db: SqliteStore = openSqliteStore(path)
  db.exec(`
    CREATE TABLE IF NOT EXISTS oauth_clients (
      client_id TEXT PRIMARY KEY,
      client_name TEXT NOT NULL,
      redirect_uris TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS oauth_tokens (
      token_hash TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
      client_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS oauth_tokens_client ON oauth_tokens (client_id);
  `)

  function pruneExpired(now: number): void {
    db.prepare('DELETE FROM oauth_tokens WHERE expires_at <= ?').run(now)
  }

  function pruneClients(): void {
    const count = db.prepare('SELECT COUNT(*) AS n FROM oauth_clients').get<{ n: number }>()?.n ?? 0
    if (count < MAX_CLIENTS) return
    db.prepare(
      `DELETE FROM oauth_clients WHERE client_id IN (
         SELECT client_id FROM oauth_clients
         WHERE client_id NOT IN (SELECT client_id FROM oauth_tokens)
         ORDER BY created_at ASC LIMIT ?
       )`,
    ).run(count - MAX_CLIENTS + 1)
  }

  function issueTokens(clientId: string, now = Date.now()): IssuedTokens {
    const accessToken = secret('lpa_')
    const refreshToken = secret('lpr_')
    const insert = db.prepare(
      'INSERT INTO oauth_tokens (token_hash, kind, client_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    db.transaction(() => {
      insert.run(digest(accessToken), 'access', clientId, now + ACCESS_TOKEN_SECONDS * 1000, now)
      insert.run(digest(refreshToken), 'refresh', clientId, now + REFRESH_TOKEN_SECONDS * 1000, now)
    })
    return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_SECONDS }
  }

  return {
    registerClient(input, now = Date.now()) {
      pruneClients()
      const client: OAuthClient = {
        clientId: `lpc_${randomBytes(16).toString('hex')}`,
        clientName: input.clientName,
        redirectUris: input.redirectUris,
        createdAt: now,
      }
      db.prepare('INSERT INTO oauth_clients (client_id, client_name, redirect_uris, created_at) VALUES (?, ?, ?, ?)').run(
        client.clientId,
        client.clientName,
        JSON.stringify(client.redirectUris),
        client.createdAt,
      )
      return client
    },
    getClient(clientId) {
      const row = db.prepare('SELECT * FROM oauth_clients WHERE client_id = ?').get<ClientRow>(clientId)
      return row ? toClient(row) : null
    },
    issueTokens,
    refreshTokens(clientId, refreshToken, now = Date.now()) {
      pruneExpired(now)
      const hash = digest(refreshToken)
      const row = db
        .prepare("SELECT client_id FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh' AND expires_at > ?")
        .get<{ client_id: string }>(hash, now)
      if (!row || row.client_id !== clientId) return null
      db.prepare('DELETE FROM oauth_tokens WHERE token_hash = ?').run(hash)
      return issueTokens(clientId, now)
    },
    verifyAccessToken(token, now = Date.now()) {
      const row = db
        .prepare("SELECT client_id, expires_at FROM oauth_tokens WHERE token_hash = ? AND kind = 'access'")
        .get<{ client_id: string; expires_at: number }>(digest(token))
      if (!row || row.expires_at <= now) return null
      return { clientId: row.client_id, expiresAt: row.expires_at }
    },
    revokeToken(token) {
      db.prepare('DELETE FROM oauth_tokens WHERE token_hash = ?').run(digest(token))
    },
    listGrants(now = Date.now()) {
      pruneExpired(now)
      const rows = db
        .prepare(
          `SELECT c.*, MAX(t.created_at) AS last_issued_at, COUNT(t.token_hash) AS live
           FROM oauth_clients c JOIN oauth_tokens t ON t.client_id = c.client_id
           GROUP BY c.client_id ORDER BY last_issued_at DESC`,
        )
        .all<ClientRow & { last_issued_at: number | null; live: number }>()
      return rows.map((row) => ({ ...toClient(row), lastIssuedAt: row.last_issued_at, live: row.live > 0 }))
    },
    revoke(clientId) {
      if (clientId) {
        const known = db.prepare('SELECT client_id FROM oauth_clients WHERE client_id = ?').get(clientId)
        db.transaction(() => {
          db.prepare('DELETE FROM oauth_tokens WHERE client_id = ?').run(clientId)
          db.prepare('DELETE FROM oauth_clients WHERE client_id = ?').run(clientId)
        })
        return known ? 1 : 0
      }
      const count = db.prepare('SELECT COUNT(DISTINCT client_id) AS n FROM oauth_tokens').get<{ n: number }>()?.n ?? 0
      db.prepare('DELETE FROM oauth_tokens').run()
      return count
    },
    close() {
      db.close()
    },
  }
}
