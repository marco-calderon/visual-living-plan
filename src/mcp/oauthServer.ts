import { createHash, randomBytes } from 'node:crypto'
import { isLoopbackHost } from '../localName'
import { MCP_SCOPE, type OAuthClient, type OAuthStore } from './oauthStore'

/** Where the MCP endpoint lives on the plan service. */
export const MCP_PATH = '/mcp'
export const PROTECTED_RESOURCE_PATH = '/.well-known/oauth-protected-resource'
export const AUTHORIZATION_SERVER_PATH = '/.well-known/oauth-authorization-server'
export const AUTHORIZE_PATH = '/oauth/authorize'
export const TOKEN_PATH = '/oauth/token'
export const REGISTER_PATH = '/oauth/register'
export const REVOKE_PATH = '/oauth/revoke'

/** A consent page and the code it hands out are each good for this long. */
const PENDING_MS = 10 * 60 * 1000
const CODE_MS = 5 * 60 * 1000
const MAX_PENDING = 100
const MAX_BODY_BYTES = 16_384
const BLOCKED_SCHEMES = new Set(['javascript', 'data', 'file', 'vbscript', 'about', 'blob', 'filesystem'])

type Pending = {
  clientId: string
  redirectUri: string
  codeChallenge: string
  state: string | null
  expiresAt: number
}

type IssuedCode = {
  clientId: string
  redirectUri: string
  codeChallenge: string
  expiresAt: number
}

export type OAuthServer = {
  /** Answer an OAuth or discovery request. Undefined when the path is not one of them. */
  handle(request: Request, peer: string): Promise<Response | undefined>
  /** The resource metadata URL a 401 from the MCP endpoint points to. */
  resourceMetadataUrl(request: Request): string
}

export function originOf(request: Request): string {
  return new URL(request.url).origin
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  })
}

function oauthError(error: string, description: string, status = 400): Response {
  return json({ error, error_description: description }, status)
}

function token(size = 32): string {
  return randomBytes(size).toString('base64url')
}

function prune<T extends { expiresAt: number }>(map: Map<string, T>, now: number): void {
  for (const [key, value] of map) if (value.expiresAt <= now) map.delete(key)
}

async function readBody(request: Request): Promise<Record<string, string>> {
  const text = await request.text()
  if (text.length > MAX_BODY_BYTES) throw new Error('Request body is too large')
  const type = request.headers.get('content-type') ?? ''
  if (type.includes('application/json')) {
    const parsed = JSON.parse(text || '{}') as Record<string, unknown>
    return Object.fromEntries(Object.entries(parsed).flatMap(([key, value]) => (typeof value === 'string' ? [[key, value]] : [])))
  }
  return Object.fromEntries(new URLSearchParams(text))
}

/**
 * A redirect URI an agent may register: https anywhere, http only back to this computer, or an app's
 * own scheme (RFC 8252). Never a fragment, and never a scheme a browser runs as code.
 */
export function allowedRedirectUri(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2000) return false
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.hash) return false
  const scheme = url.protocol.slice(0, -1).toLowerCase()
  if (scheme === 'https') return true
  if (scheme === 'http') return isLoopbackHost(url.hostname)
  return /^[a-z][a-z0-9+.-]*$/.test(scheme) && !BLOCKED_SCHEMES.has(scheme)
}

/** Exact match, except a loopback http redirect may use any port (RFC 8252 section 7.3). */
export function redirectMatches(registered: string, presented: string): boolean {
  if (registered === presented) return true
  try {
    const left = new URL(registered)
    const right = new URL(presented)
    if (left.protocol !== 'http:' || right.protocol !== 'http:') return false
    if (!isLoopbackHost(left.hostname) || left.hostname !== right.hostname) return false
    return left.pathname === right.pathname && left.search === right.search
  } catch {
    return false
  }
}

/** The redirect the person's browser follows with the outcome of the consent page. */
function redirectWith(redirectUri: string, params: Record<string, string | null>): Response {
  const url = new URL(redirectUri)
  for (const [key, value] of Object.entries(params)) if (value !== null) url.searchParams.set(key, value)
  return new Response(null, { status: 303, headers: { location: url.toString(), 'cache-control': 'no-store' } })
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'x-frame-options': 'DENY',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  // Not no-referrer: browsers then send `Origin: null` on the form post, and the service refuses it as
  // cross-site. same-origin keeps the real Origin on Allow and still sends no referrer to the agent.
  'referrer-policy': 'same-origin',
}

function page(title: string, body: string, status = 200): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
:root { color-scheme: light dark; --bg: #ffffff; --fg: #0a0a0a; --muted: #52525b; --line: #e4e4e7; --primary: #0a0a0a; --on-primary: #ffffff; }
@media (prefers-color-scheme: dark) { :root { --bg: #0a0a0a; --fg: #fafafa; --muted: #a1a1aa; --line: #27272a; --primary: #fafafa; --on-primary: #0a0a0a; } }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px 16px; background: var(--bg); color: var(--fg); font: 15px/1.5 "DM Sans", Inter, system-ui, sans-serif; }
main { width: 100%; max-width: 440px; }
.eyebrow { font-size: 12px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; color: var(--muted); margin: 0 0 8px; }
h1 { font-size: 24px; line-height: 1.2; letter-spacing: -.01em; margin: 0 0 12px; }
p { margin: 0 0 12px; color: var(--muted); }
strong { color: var(--fg); }
code { font: 13px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; overflow-wrap: anywhere; }
ul { margin: 0 0 20px; padding: 16px 0 0 20px; border-top: 1px solid var(--line); color: var(--muted); }
li { margin-bottom: 4px; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
button { font: inherit; font-weight: 600; border-radius: 999px; padding: 10px 20px; cursor: pointer; border: 1px solid var(--line); background: transparent; color: var(--fg); }
button.primary { background: var(--primary); color: var(--on-primary); border-color: var(--primary); }
</style>
</head>
<body><main>${body}</main></body>
</html>`
  return new Response(html, { status, headers: PAGE_HEADERS })
}

function errorPage(message: string, status = 400): Response {
  return page(
    'Living Plan sign-in',
    `<p class="eyebrow">Living Plan</p><h1>This sign-in cannot continue</h1><p>${escapeHtml(message)}</p>`,
    status,
  )
}

function consentPage(client: OAuthClient, redirectUri: string, requestId: string): Response {
  let target = redirectUri
  try {
    const url = new URL(redirectUri)
    target = url.protocol === 'http:' || url.protocol === 'https:' ? url.host : url.protocol
  } catch {
    // Shown as registered.
  }
  return page(
    'Allow agent access',
    `<p class="eyebrow">Living Plan · Agent access</p>
<h1>Allow ${escapeHtml(client.clientName)} to use your plans?</h1>
<p>It is asking to connect to Living Plan on this computer. Allow it only if you just added Living Plan to an agent.</p>
<ul>
<li>Open plan files on this computer and show them as pages</li>
<li>Read what you answer, approve, and comment on those pages</li>
<li>Change a plan's mode, reply to comments, and close plans</li>
</ul>
<p>The sign-in returns to <code>${escapeHtml(target)}</code>.</p>
<form method="post" action="${AUTHORIZE_PATH}" class="actions">
<input type="hidden" name="request" value="${escapeHtml(requestId)}">
<button class="primary" type="submit" name="decision" value="allow">Allow</button>
<button type="submit" name="decision" value="deny">Deny</button>
</form>`,
  )
}

function pkceMatches(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false
  return createHash('sha256').update(verifier).digest('base64url') === challenge
}

/** A `resource` parameter names this service's MCP endpoint, on whichever host name the agent used. */
function resourceIsOurs(value: string | null): boolean {
  if (!value) return true
  try {
    return new URL(value).pathname.replace(/\/$/, '') === MCP_PATH
  } catch {
    return false
  }
}

function scopeIsOurs(value: string | null): boolean {
  if (!value) return true
  return value.split(/\s+/).filter(Boolean).every((scope) => scope === MCP_SCOPE)
}

/**
 * The OAuth 2.1 authorization server for the MCP endpoint, built into the plan service.
 *
 * Agents register themselves (RFC 7591), send the person to the consent page, and trade the code for
 * tokens with PKCE. Only a browser on this computer can allow access, so a page reached over the LAN
 * or through `--host` cannot grant it.
 */
export function createOAuthServer(store: OAuthStore, options: { now?: () => number } = {}): OAuthServer {
  const now = options.now ?? Date.now
  const pending = new Map<string, Pending>()
  const codes = new Map<string, IssuedCode>()

  function authorizationServerMetadata(origin: string) {
    return {
      issuer: origin,
      authorization_endpoint: `${origin}${AUTHORIZE_PATH}`,
      token_endpoint: `${origin}${TOKEN_PATH}`,
      registration_endpoint: `${origin}${REGISTER_PATH}`,
      revocation_endpoint: `${origin}${REVOKE_PATH}`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [MCP_SCOPE],
      authorization_response_iss_parameter_supported: true,
      client_id_metadata_document_supported: false,
    }
  }

  function protectedResourceMetadata(origin: string) {
    return {
      resource: `${origin}${MCP_PATH}`,
      authorization_servers: [origin],
      scopes_supported: [MCP_SCOPE],
      bearer_methods_supported: ['header'],
      resource_name: 'Living Plan',
    }
  }

  async function register(request: Request): Promise<Response> {
    let body: Record<string, unknown>
    try {
      const text = await request.text()
      if (text.length > MAX_BODY_BYTES) return oauthError('invalid_client_metadata', 'Registration is too large')
      body = JSON.parse(text || '{}') as Record<string, unknown>
    } catch {
      return oauthError('invalid_client_metadata', 'Send the registration as a JSON object')
    }
    const uris = body.redirect_uris
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10) {
      return oauthError('invalid_redirect_uri', 'redirect_uris needs one to ten URIs')
    }
    if (!uris.every(allowedRedirectUri)) {
      return oauthError('invalid_redirect_uri', 'Each redirect URI must be https, http on this computer, or an app scheme')
    }
    const name = typeof body.client_name === 'string' && body.client_name.trim() ? body.client_name.trim().slice(0, 100) : 'An MCP client'
    const client = store.registerClient({ clientName: name, redirectUris: uris as string[] }, now())
    return json(
      {
        client_id: client.clientId,
        client_id_issued_at: Math.floor(client.createdAt / 1000),
        client_name: client.clientName,
        redirect_uris: client.redirectUris,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        scope: MCP_SCOPE,
      },
      201,
    )
  }

  function authorizeGet(request: Request, peer: string): Response {
    const params = new URL(request.url).searchParams
    const client = store.getClient(params.get('client_id') ?? '')
    if (!client) return errorPage('The agent is not registered with this Living Plan service. Remove Living Plan from the agent and add it again.')
    const presented = params.get('redirect_uri')
    const redirectUri = presented ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : null)
    if (!redirectUri || !client.redirectUris.some((registered) => redirectMatches(registered, redirectUri))) {
      return errorPage('The agent asked to return to an address it did not register.')
    }
    const state = params.get('state')
    const fail = (error: string, description: string) =>
      redirectWith(redirectUri, { error, error_description: description, state, iss: originOf(request) })
    if (params.get('response_type') !== 'code') return fail('unsupported_response_type', 'Only the code flow is supported')
    const challenge = params.get('code_challenge')
    if (!challenge || params.get('code_challenge_method') !== 'S256') {
      return fail('invalid_request', 'PKCE with S256 is required')
    }
    if (!scopeIsOurs(params.get('scope'))) return fail('invalid_scope', `The only scope is ${MCP_SCOPE}`)
    if (!resourceIsOurs(params.get('resource'))) return fail('invalid_target', 'The resource is not this MCP server')
    if (!isLoopbackHost(peer)) {
      return errorPage('Open this page in a browser on the computer that runs Living Plan to allow an agent.', 403)
    }
    const at = now()
    prune(pending, at)
    if (pending.size >= MAX_PENDING) return errorPage('Too many sign-ins are waiting. Try again in a few minutes.', 429)
    const requestId = token(24)
    pending.set(requestId, { clientId: client.clientId, redirectUri, codeChallenge: challenge, state, expiresAt: at + PENDING_MS })
    return consentPage(client, redirectUri, requestId)
  }

  async function authorizePost(request: Request, peer: string): Promise<Response> {
    if (!isLoopbackHost(peer)) return errorPage('Allow agents from a browser on the computer that runs Living Plan.', 403)
    let body: Record<string, string>
    try {
      body = await readBody(request)
    } catch {
      return errorPage('The answer could not be read.')
    }
    const at = now()
    prune(pending, at)
    const waiting = pending.get(body.request ?? '')
    if (!waiting) return errorPage('This page expired. Start the sign-in from the agent again.')
    pending.delete(body.request ?? '')
    const iss = originOf(request)
    if (body.decision !== 'allow') {
      return redirectWith(waiting.redirectUri, { error: 'access_denied', error_description: 'The person denied access', state: waiting.state, iss })
    }
    prune(codes, at)
    const code = token(32)
    codes.set(code, {
      clientId: waiting.clientId,
      redirectUri: waiting.redirectUri,
      codeChallenge: waiting.codeChallenge,
      expiresAt: at + CODE_MS,
    })
    return redirectWith(waiting.redirectUri, { code, state: waiting.state, iss })
  }

  async function tokenRequest(request: Request): Promise<Response> {
    let body: Record<string, string>
    try {
      body = await readBody(request)
    } catch {
      return oauthError('invalid_request', 'The request body could not be read')
    }
    const clientId = body.client_id ?? ''
    const client = store.getClient(clientId)
    if (!client) return oauthError('invalid_client', 'Unknown client', 401)
    const tokens = (() => {
      if (body.grant_type === 'authorization_code') {
        const at = now()
        prune(codes, at)
        const issued = codes.get(body.code ?? '')
        // A code works once, even when the exchange fails.
        if (issued) codes.delete(body.code ?? '')
        if (!issued || issued.clientId !== clientId) return oauthError('invalid_grant', 'The code is not valid')
        if (body.redirect_uri !== undefined && body.redirect_uri !== issued.redirectUri) {
          return oauthError('invalid_grant', 'redirect_uri does not match the authorization request')
        }
        if (!pkceMatches(body.code_verifier ?? '', issued.codeChallenge)) {
          return oauthError('invalid_grant', 'The code verifier does not match')
        }
        if (!resourceIsOurs(body.resource ?? null)) return oauthError('invalid_target', 'The resource is not this MCP server')
        return store.issueTokens(clientId, at)
      }
      if (body.grant_type === 'refresh_token') {
        const refreshed = store.refreshTokens(clientId, body.refresh_token ?? '', now())
        return refreshed ?? oauthError('invalid_grant', 'The refresh token is not valid')
      }
      return oauthError('unsupported_grant_type', 'Use authorization_code or refresh_token')
    })()
    if (tokens instanceof Response) return tokens
    return json(
      {
        access_token: tokens.accessToken,
        token_type: 'Bearer',
        expires_in: tokens.expiresIn,
        refresh_token: tokens.refreshToken,
        scope: MCP_SCOPE,
      },
      200,
      { pragma: 'no-cache' },
    )
  }

  async function revoke(request: Request): Promise<Response> {
    try {
      const body = await readBody(request)
      if (body.token) store.revokeToken(body.token)
    } catch {
      return oauthError('invalid_request', 'The request body could not be read')
    }
    return new Response(null, { status: 200, headers: { 'cache-control': 'no-store' } })
  }

  return {
    async handle(request, peer) {
      const { pathname } = new URL(request.url)
      const method = request.method.toUpperCase()
      const origin = originOf(request)
      if (pathname === PROTECTED_RESOURCE_PATH || pathname === `${PROTECTED_RESOURCE_PATH}${MCP_PATH}`) {
        return method === 'GET' ? json(protectedResourceMetadata(origin)) : undefined
      }
      if (pathname === AUTHORIZATION_SERVER_PATH) {
        return method === 'GET' ? json(authorizationServerMetadata(origin)) : undefined
      }
      if (pathname === REGISTER_PATH && method === 'POST') return register(request)
      if (pathname === AUTHORIZE_PATH && method === 'GET') return authorizeGet(request, peer)
      if (pathname === AUTHORIZE_PATH && method === 'POST') return authorizePost(request, peer)
      if (pathname === TOKEN_PATH && method === 'POST') return tokenRequest(request)
      if (pathname === REVOKE_PATH && method === 'POST') return revoke(request)
      return undefined
    },
    resourceMetadataUrl(request) {
      return `${originOf(request)}${PROTECTED_RESOURCE_PATH}${MCP_PATH}`
    },
  }
}
