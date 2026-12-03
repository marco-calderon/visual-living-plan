import { isLoopbackHost } from '../localName'
import { MCP_SCOPE, randomBase64Url, sha256Base64Url, type OAuthClient, type OAuthStore } from './oauthCore'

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
const MAX_BODY_BYTES = 16_384
const BLOCKED_SCHEMES = new Set(['javascript', 'data', 'file', 'vbscript', 'about', 'blob', 'filesystem'])

/** The person who may answer a consent page. `subject` is their account id, null on this machine. */
export type ConsentPerson = { subject: string | null; who: string }

/**
 * Who may allow an agent, and how the consent page describes it. The service on this machine lets a
 * browser on the same computer answer. The hosted Worker lets the signed-in account answer.
 */
export type ConsentGate = {
  /** The person, or the response that refuses them or sends them to sign in first. */
  person(request: Request, peer: string, step: 'show' | 'answer'): Promise<ConsentPerson | Response>
  /** One sentence under the heading: what the agent connects to. */
  connectsTo(person: ConsentPerson): string
  /** What the agent may do once allowed. */
  abilities: string[]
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

/** Only a browser on the computer that runs the service may allow an agent. */
export const LOCAL_CONSENT: ConsentGate = {
  async person(_request, peer, step) {
    if (isLoopbackHost(peer)) return { subject: null, who: 'this computer' }
    return oauthErrorPage(
      step === 'show'
        ? 'Open this page in a browser on the computer that runs Living Plan to allow an agent.'
        : 'Allow agents from a browser on the computer that runs Living Plan.',
      403,
    )
  },
  connectsTo: () => 'It is asking to connect to Living Plan on this computer. Allow it only if you just added Living Plan to an agent.',
  abilities: [
    'Open plan files on this computer and show them as pages',
    'Read what you answer, approve, and comment on those pages',
    "Change a plan's mode, reply to comments, and close plans",
  ],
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

export function oauthErrorPage(message: string, status = 400): Response {
  return page(
    'Living Plan sign-in',
    `<p class="eyebrow">Living Plan</p><h1>This sign-in cannot continue</h1><p>${escapeHtml(message)}</p>`,
    status,
  )
}

function consentPage(gate: ConsentGate, person: ConsentPerson, client: OAuthClient, redirectUri: string, requestId: string): Response {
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
<p>${escapeHtml(gate.connectsTo(person))}</p>
<ul>
${gate.abilities.map((ability) => `<li>${escapeHtml(ability)}</li>`).join('\n')}
</ul>
<p>The sign-in returns to <code>${escapeHtml(target)}</code>.</p>
<form method="post" action="${AUTHORIZE_PATH}" class="actions">
<input type="hidden" name="request" value="${escapeHtml(requestId)}">
<button class="primary" type="submit" name="decision" value="allow">Allow</button>
<button type="submit" name="decision" value="deny">Deny</button>
</form>`,
  )
}

async function pkceMatches(verifier: string, challenge: string): Promise<boolean> {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false
  return (await sha256Base64Url(verifier)) === challenge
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

export type OAuthServerOptions = {
  /** Who may allow an agent. Default: a browser on this computer. */
  consent?: ConsentGate
  /** The issuer and the origin in every URL the server hands out. Default: the request's own origin. */
  origin?: (request: Request) => string
  now?: () => number
}

/**
 * The OAuth 2.1 authorization server for the MCP endpoint, built into the plan service and the hosted
 * Worker.
 *
 * Agents register themselves (RFC 7591), send the person to the consent page, and trade the code for
 * tokens with PKCE. The consent gate decides who may answer: a browser on this computer, or the
 * signed-in account on the hosted Worker. Consent pages and codes live in the store, so a Worker
 * isolate that did not show the page can still take the answer.
 */
export function createOAuthServer(store: OAuthStore, options: OAuthServerOptions = {}): OAuthServer {
  const now = options.now ?? Date.now
  const gate = options.consent ?? LOCAL_CONSENT
  const originFor = options.origin ?? originOf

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
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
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
    const client = await store.registerClient({ clientName: name, redirectUris: uris as string[] }, now())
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

  async function authorizeGet(request: Request, peer: string): Promise<Response> {
    const params = new URL(request.url).searchParams
    const client = await store.getClient(params.get('client_id') ?? '')
    if (!client) return oauthErrorPage('The agent is not registered with Living Plan. Remove Living Plan from the agent and add it again.')
    const presented = params.get('redirect_uri')
    const redirectUri = presented ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : null)
    if (!redirectUri || !client.redirectUris.some((registered) => redirectMatches(registered, redirectUri))) {
      return oauthErrorPage('The agent asked to return to an address it did not register.')
    }
    const state = params.get('state')
    const fail = (error: string, description: string) =>
      redirectWith(redirectUri, { error, error_description: description, state, iss: originFor(request) })
    if (params.get('response_type') !== 'code') return fail('unsupported_response_type', 'Only the code flow is supported')
    const challenge = params.get('code_challenge')
    if (!challenge || params.get('code_challenge_method') !== 'S256') {
      return fail('invalid_request', 'PKCE with S256 is required')
    }
    if (!scopeIsOurs(params.get('scope'))) return fail('invalid_scope', `The only scope is ${MCP_SCOPE}`)
    if (!resourceIsOurs(params.get('resource'))) return fail('invalid_target', 'The resource is not this MCP server')
    const person = await gate.person(request, peer, 'show')
    if (person instanceof Response) return person
    const at = now()
    const requestId = randomBase64Url(24)
    const saved = await store.savePending(
      requestId,
      { clientId: client.clientId, redirectUri, codeChallenge: challenge, state, subject: person.subject, expiresAt: at + PENDING_MS },
      at,
    )
    if (!saved) return oauthErrorPage('Too many sign-ins are waiting. Try again in a few minutes.', 429)
    return consentPage(gate, person, client, redirectUri, requestId)
  }

  async function authorizePost(request: Request, peer: string): Promise<Response> {
    const iss = originFor(request)
    // A form on another site cannot answer for the person. Browsers send Origin on every form post.
    const from = request.headers.get('origin')
    if (from !== null && from !== iss) return oauthErrorPage('Answer the sign-in on the Living Plan page.', 403)
    const person = await gate.person(request, peer, 'answer')
    if (person instanceof Response) return person
    let body: Record<string, string>
    try {
      body = await readBody(request)
    } catch {
      return oauthErrorPage('The answer could not be read.')
    }
    const at = now()
    const waiting = await store.takePending(body.request ?? '', at)
    if (!waiting) return oauthErrorPage('This page expired. Start the sign-in from the agent again.')
    // The page was shown to one account. Another account signed in since cannot answer it.
    if (waiting.subject !== person.subject) return oauthErrorPage('This page was opened by another account. Start the sign-in from the agent again.', 403)
    if (body.decision !== 'allow') {
      return redirectWith(waiting.redirectUri, { error: 'access_denied', error_description: 'The person denied access', state: waiting.state, iss })
    }
    const code = randomBase64Url(32)
    await store.saveCode(
      code,
      {
        clientId: waiting.clientId,
        redirectUri: waiting.redirectUri,
        codeChallenge: waiting.codeChallenge,
        subject: waiting.subject,
        expiresAt: at + CODE_MS,
      },
      at,
    )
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
    const client = await store.getClient(clientId)
    if (!client) return oauthError('invalid_client', 'Unknown client', 401)
    const tokens = await (async () => {
      if (body.grant_type === 'authorization_code') {
        const at = now()
        // A code works once, even when the exchange fails.
        const issued = await store.takeCode(body.code ?? '', at)
        if (!issued || issued.clientId !== clientId) return oauthError('invalid_grant', 'The code is not valid')
        if (body.redirect_uri !== undefined && body.redirect_uri !== issued.redirectUri) {
          return oauthError('invalid_grant', 'redirect_uri does not match the authorization request')
        }
        if (!(await pkceMatches(body.code_verifier ?? '', issued.codeChallenge))) {
          return oauthError('invalid_grant', 'The code verifier does not match')
        }
        if (!resourceIsOurs(body.resource ?? null)) return oauthError('invalid_target', 'The resource is not this MCP server')
        return store.issueTokens(clientId, issued.subject, at)
      }
      if (body.grant_type === 'refresh_token') {
        const refreshed = await store.refreshTokens(clientId, body.refresh_token ?? '', now())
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
      if (body.token) await store.revokeToken(body.token)
    } catch {
      return oauthError('invalid_request', 'The request body could not be read')
    }
    return new Response(null, { status: 200, headers: { 'cache-control': 'no-store' } })
  }

  return {
    async handle(request, peer) {
      const { pathname } = new URL(request.url)
      const method = request.method.toUpperCase()
      const origin = originFor(request)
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
      return `${originFor(request)}${PROTECTED_RESOURCE_PATH}${MCP_PATH}`
    },
  }
}
