/**
 * What the MCP OAuth server needs from storage, shared by the plan service on this machine (SQLite)
 * and the hosted Worker (D1). No Node imports: the Worker bundles this file.
 */

/** The one scope a token carries: drive the plans this host keeps. */
export const MCP_SCOPE = 'plans'
export const ACCESS_TOKEN_SECONDS = 60 * 60
export const REFRESH_TOKEN_SECONDS = 30 * 24 * 60 * 60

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

/**
 * Who a token acts for. `subject` is the account id on the hosted Worker. The service on this machine
 * has no accounts, so its tokens carry null.
 */
export type AccessGrant = {
  clientId: string
  subject: string | null
  expiresAt: number
}

/** A consent page waiting for Allow or Deny. `subject` is the person it was shown to. */
export type PendingConsent = {
  clientId: string
  redirectUri: string
  codeChallenge: string
  state: string | null
  subject: string | null
  expiresAt: number
}

/** An authorization code waiting to be traded for tokens. */
export type IssuedCode = {
  clientId: string
  redirectUri: string
  codeChallenge: string
  subject: string | null
  expiresAt: number
}

export type OAuthStore = {
  registerClient(input: { clientName: string; redirectUris: string[] }, now: number): Promise<OAuthClient>
  getClient(clientId: string): Promise<OAuthClient | null>
  issueTokens(clientId: string, subject: string | null, now: number): Promise<IssuedTokens>
  /** Trade a refresh token for new tokens. The old refresh token stops working. */
  refreshTokens(clientId: string, refreshToken: string, now: number): Promise<IssuedTokens | null>
  verifyAccessToken(token: string, now: number): Promise<AccessGrant | null>
  revokeToken(token: string): Promise<void>
  /** Remember a consent page. Returns false when too many are waiting. */
  savePending(id: string, pending: PendingConsent, now: number): Promise<boolean>
  /** The consent page, once: it is forgotten as it is read. */
  takePending(id: string, now: number): Promise<PendingConsent | null>
  saveCode(code: string, issued: IssuedCode, now: number): Promise<void>
  /** The code, once: it is forgotten as it is read, so a failed exchange cannot be tried again. */
  takeCode(code: string, now: number): Promise<IssuedCode | null>
}

/** Tokens and codes are stored as their SHA-256, so a copy of the database cannot be replayed. */
export async function sha256Hex(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function sha256Base64Url(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))
  return base64Url(bytes)
}

export function randomBase64Url(size = 32): string {
  const bytes = new Uint8Array(size)
  crypto.getRandomValues(bytes)
  return base64Url(bytes)
}

export function randomHex(size = 16): string {
  const bytes = new Uint8Array(size)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

function base64Url(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function accessTokenSecret(): string {
  return `lpa_${randomBase64Url(32)}`
}

export function refreshTokenSecret(): string {
  return `lpr_${randomBase64Url(32)}`
}

export function newClientId(): string {
  return `lpc_${randomHex(16)}`
}

export function parseRedirectUris(value: string): string[] {
  try {
    const parsed = JSON.parse(value) as unknown
    return Array.isArray(parsed) ? parsed.filter((uri): uri is string => typeof uri === 'string') : []
  } catch {
    return []
  }
}
