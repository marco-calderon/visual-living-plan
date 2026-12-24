import {
  bearerAuthChallengeResponse,
  createMcpHandler,
  OAuthError,
  OAuthErrorCode,
  verifyBearerToken,
  type AuthInfo,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/server'
import { MCP_SCOPE } from '../mcp/oauthCore'
import {
  AUTHORIZATION_SERVER_PATH,
  AUTHORIZE_PATH,
  createOAuthServer,
  MCP_PATH,
  oauthErrorPage,
  PROTECTED_RESOURCE_PATH,
  type ConsentGate,
} from '../mcp/oauthServer'
import { SHELL_CACHE_VERSION } from '../shellCache'
import { createAuthFor, originFor, readSession, type HostEnv } from './app'
import { hostedOAuthStore } from './mcpOAuthStore'
import { createHostedPlanTools } from './mcpTools'
import { reportError } from './reportError'

/** `/mcp`, the OAuth routes, and the two discovery documents. */
export function isHostedMcpPath(pathname: string): boolean {
  return (
    pathname === MCP_PATH ||
    pathname.startsWith('/oauth/') ||
    pathname === AUTHORIZATION_SERVER_PATH ||
    pathname === PROTECTED_RESOURCE_PATH ||
    pathname === `${PROTECTED_RESOURCE_PATH}${MCP_PATH}`
  )
}

/**
 * The signed-in account allows an agent. Someone who is not signed in goes to the sign-in page first
 * and comes back to the consent page after.
 */
function accountConsent(env: HostEnv): ConsentGate {
  return {
    async person(request, _peer, step) {
      const session = await readSession(createAuthFor(env, request), request, env.DB)
      if (session) return { subject: session.user.id, who: session.user.email }
      if (step === 'answer') return oauthErrorPage('Sign in to Living Plan, then start the sign-in from the agent again.', 401)
      const url = new URL(request.url)
      const next = `${AUTHORIZE_PATH}${url.search}`
      return new Response(null, {
        status: 302,
        headers: { location: `/login?next=${encodeURIComponent(next)}`, 'cache-control': 'no-store' },
      })
    },
    connectsTo: (person) =>
      `It is asking to use the Living Plan account ${person.who}. Allow it only if you just added Living Plan to an agent.`,
    abilities: [
      'Publish plans to this account and show them as pages',
      'Read what you answer, approve, and comment on those pages',
      "Change a plan's mode, reply to comments, and close plans",
    ],
  }
}

/**
 * Agents that run in a browser call the MCP server and the token endpoint from another origin. Every
 * call carries a bearer token or a PKCE code, never a cookie, so any origin may make it. The consent
 * page is not listed: it is a page, not an API.
 */
const CORS_HEADERS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, accept, last-event-id, mcp-protocol-version, mcp-session-id',
  'access-control-expose-headers': 'www-authenticate, mcp-protocol-version, mcp-session-id',
  'access-control-max-age': '86400',
}

function corsAllowed(pathname: string): boolean {
  return pathname !== AUTHORIZE_PATH
}

function withCors(response: Response): Response {
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(CORS_HEADERS)) headers.set(key, value)
  // A streamed MCP answer keeps its body and its webSocket-free status.
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/** Answer an MCP or OAuth request on the hosted Worker. Undefined for any other path. */
export async function handleHostedMcp(request: Request, env: HostEnv): Promise<Response | undefined> {
  const { pathname } = new URL(request.url)
  if (!isHostedMcpPath(pathname)) return undefined
  const cors = corsAllowed(pathname)
  if (request.method === 'OPTIONS') return cors ? new Response(null, { status: 204, headers: CORS_HEADERS }) : undefined
  const answered = await answer(request, env)
  if (!answered) return undefined
  return cors ? withCors(answered) : answered
}

async function answer(request: Request, env: HostEnv): Promise<Response | undefined> {
  const store = hostedOAuthStore(env.DB)
  const origin = (incoming: Request) => originFor(incoming, env)
  const oauth = createOAuthServer(store, { consent: accountConsent(env), origin })
  const handled = await oauth.handle(request, '')
  if (handled) return handled
  if (new URL(request.url).pathname !== MCP_PATH) return undefined

  const resourceMetadataUrl = oauth.resourceMetadataUrl(request)
  const verifier: OAuthTokenVerifier = {
    async verifyAccessToken(token): Promise<AuthInfo> {
      const grant = await store.verifyAccessToken(token, Date.now())
      if (!grant?.subject) throw new OAuthError(OAuthErrorCode.InvalidToken, 'The token is not valid or has expired')
      return {
        token,
        clientId: grant.clientId,
        scopes: [MCP_SCOPE],
        expiresAt: Math.floor(grant.expiresAt / 1000),
        extra: { userId: grant.subject },
      }
    },
  }
  let authInfo: AuthInfo
  try {
    authInfo = await verifyBearerToken(request.headers.get('authorization'), {
      verifier,
      requiredScopes: [MCP_SCOPE],
      resourceMetadataUrl,
    })
  } catch (error) {
    if (!(error instanceof OAuthError)) reportError('MCP token check failed', error)
    return bearerAuthChallengeResponse(error, { requiredScopes: [MCP_SCOPE], resourceMetadataUrl })
  }
  const userId = String(authInfo.extra?.userId ?? '')
  const user = await env.DB.prepare('SELECT id, tier FROM user WHERE id = ?').bind(userId).first<{ id: string; tier: string | null }>()
  if (!user) {
    return bearerAuthChallengeResponse(new OAuthError(OAuthErrorCode.InvalidToken, 'The account for this token no longer exists'), {
      requiredScopes: [MCP_SCOPE],
      resourceMetadataUrl,
    })
  }
  const handler = createMcpHandler(
    ({ era }) =>
      createHostedPlanTools({ env, origin: origin(request), user: { id: user.id, tier: user.tier }, version: SHELL_CACHE_VERSION, era }),
    // Always stream, so a long wait_for_events carries keep-alive frames instead of an idle socket.
    { responseMode: 'sse' },
  )
  return handler.fetch(request, { authInfo })
}
