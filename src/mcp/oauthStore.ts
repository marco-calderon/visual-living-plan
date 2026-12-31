import { join } from 'node:path'
import { openSqliteStore, type SqliteStore } from '../store/sqlite'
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
} from './oauthCore'

export { ACCESS_TOKEN_SECONDS, MCP_SCOPE, REFRESH_TOKEN_SECONDS } from './oauthCore'
export type { AccessGrant, IssuedTokens, OAuthClient } from './oauthCore'

/** Registered agents kept at most. The oldest one with no live token goes first. */
const MAX_CLIENTS = 200
/** Consent pages waiting at once. */
const MAX_PENDING = 100

export type GrantSummary = OAuthClient & { lastIssuedAt: number | null; live: boolean }

/** The store on this machine. It also lists and signs out agents for the Settings tab. */
export type LocalOAuthStore = OAuthStore & {
  /** Agents that were allowed, newest first. */
  listGrants(now?: number): GrantSummary[]
  /** Drop every token, or one agent's tokens and its registration. Returns how many agents lost access. */
  revoke(clientId?: string): number
  close(): void
}

export function oauthDatabasePath(home: string): string {
  return join(home, 'mcp-oauth.sqlite')
}

type ClientRow = { client_id: string; client_name: string; redirect_uris: string; created_at: number }

function toClient(row: ClientRow): OAuthClient {
  return {
    clientId: row.client_id,
    clientName: row.client_name,
    redirectUris: parseRedirectUris(row.redirect_uris),
    createdAt: row.created_at,
  }
}

function prune<T extends { expiresAt: number }>(map: Map<string, T>, now: number): void {
  for (const [key, value] of map) if (value.expiresAt <= now) map.delete(key)
}

/**
 * Clients and token hashes in `mcp-oauth.sqlite`, so a service restart keeps every agent signed in.
 * Consent pages and codes stay in memory: a restart only interrupts a sign-in in progress.
 */
export function openOAuthStore(path: string): LocalOAuthStore {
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
  const pending = new Map<string, PendingConsent>()
  const codes = new Map<string, IssuedCode>()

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

  async function issueTokens(clientId: string, _subject: string | null, now: number): Promise<IssuedTokens> {
    const accessToken = accessTokenSecret()
    const refreshToken = refreshTokenSecret()
    const [accessHash, refreshHash] = await Promise.all([sha256Hex(accessToken), sha256Hex(refreshToken)])
    const insert = db.prepare(
      'INSERT INTO oauth_tokens (token_hash, kind, client_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    )
    db.transaction(() => {
      insert.run(accessHash, 'access', clientId, now + ACCESS_TOKEN_SECONDS * 1000, now)
      insert.run(refreshHash, 'refresh', clientId, now + REFRESH_TOKEN_SECONDS * 1000, now)
    })
    return { accessToken, refreshToken, expiresIn: ACCESS_TOKEN_SECONDS }
  }

  return {
    async registerClient(input, now) {
      pruneClients()
      const client: OAuthClient = {
        clientId: newClientId(),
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
    async getClient(clientId) {
      const row = db.prepare('SELECT * FROM oauth_clients WHERE client_id = ?').get<ClientRow>(clientId)
      return row ? toClient(row) : null
    },
    issueTokens,
    async refreshTokens(clientId, refreshToken, now) {
      pruneExpired(now)
      const hash = await sha256Hex(refreshToken)
      const row = db
        .prepare("SELECT client_id FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh' AND expires_at > ?")
        .get<{ client_id: string }>(hash, now)
      if (!row || row.client_id !== clientId) return null
      db.prepare('DELETE FROM oauth_tokens WHERE token_hash = ?').run(hash)
      return issueTokens(clientId, null, now)
    },
    async verifyAccessToken(token, now) {
      const row = db
        .prepare("SELECT client_id, expires_at FROM oauth_tokens WHERE token_hash = ? AND kind = 'access'")
        .get<{ client_id: string; expires_at: number }>(await sha256Hex(token))
      if (!row || row.expires_at <= now) return null
      return { clientId: row.client_id, subject: null, expiresAt: row.expires_at }
    },
    async revokeToken(token) {
      db.prepare('DELETE FROM oauth_tokens WHERE token_hash = ?').run(await sha256Hex(token))
    },
    async savePending(id, consent, now) {
      prune(pending, now)
      if (pending.size >= MAX_PENDING) return false
      pending.set(id, consent)
      return true
    },
    async takePending(id, now) {
      prune(pending, now)
      const found = pending.get(id) ?? null
      pending.delete(id)
      return found
    },
    async saveCode(code, issued, now) {
      prune(codes, now)
      codes.set(code, issued)
    },
    async takeCode(code, now) {
      prune(codes, now)
      const found = codes.get(code) ?? null
      codes.delete(code)
      return found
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
