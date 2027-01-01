import {
  bearerAuthChallengeResponse,
  createMcpHandler,
  OAuthError,
  OAuthErrorCode,
  verifyBearerToken,
  type AuthInfo,
  type OAuthTokenVerifier,
} from '@modelcontextprotocol/server'
import type { OpenedIn } from '../openUrl'
import type { PlanHost } from '../planHost'
import { recordLog } from '../serviceLog'
import { LocalWaitTasks } from './localWaitTasks'
import { createOAuthServer, MCP_PATH } from './oauthServer'
import { MCP_SCOPE, oauthDatabasePath, openOAuthStore, type LocalOAuthStore } from './oauthStore'
import { createPlanToolServer, type PlanToolOptions } from './planTools'

export type McpEndpoint = {
  /** Answer `/mcp`, the OAuth routes, and their discovery documents. Undefined for any other path. */
  handle(request: Request, peer: string): Promise<Response | undefined>
  store: LocalOAuthStore
  close(): Promise<void>
}

/**
 * The MCP server on the plan service: `/mcp` speaks MCP 2026-07-28 and the 2025 revisions, and takes
 * only a bearer token from the built-in OAuth server. Tokens live in `mcp-oauth.sqlite` beside the
 * registry, so a service restart keeps every agent signed in.
 */
export function createMcpEndpoint(options: {
  home: string
  planHost: PlanHost
  planUrl: (id: string) => string
  openPage: (url: string) => Promise<OpenedIn | null | void>
  projects: PlanToolOptions['projects']
  plans: PlanToolOptions['plans']
  planProject: PlanToolOptions['planProject']
  version: string
}): McpEndpoint {
  const store = openOAuthStore(oauthDatabasePath(options.home))
  const oauth = createOAuthServer(store)
  // Outlives the per-request servers, so a task started by one request is there for the next.
  const tasks = new LocalWaitTasks()
  const verifier: OAuthTokenVerifier = {
    async verifyAccessToken(token): Promise<AuthInfo> {
      const grant = await store.verifyAccessToken(token, Date.now())
      if (!grant) throw new OAuthError(OAuthErrorCode.InvalidToken, 'The token is not valid or has expired')
      return { token, clientId: grant.clientId, scopes: [MCP_SCOPE], expiresAt: Math.floor(grant.expiresAt / 1000) }
    },
  }
  const handler = createMcpHandler(
    ({ era, authInfo }) =>
      createPlanToolServer({
        planHost: options.planHost,
        planUrl: options.planUrl,
        openPage: options.openPage,
        projects: options.projects,
        plans: options.plans,
        planProject: options.planProject,
        version: options.version,
        // Tasks are a 2026-07-28 extension, and each belongs to the agent that started it.
        ...(era === 'modern' && authInfo?.clientId ? { tasks: { store: tasks, owner: authInfo.clientId } } : {}),
      }),
    {
      // Always stream, so a long wait_for_events carries keep-alive frames instead of an idle socket.
      responseMode: 'sse',
      onerror: (error) => {
        void recordLog({ level: 'warn', message: `MCP: ${error.message}`, source: 'server', echo: false }).catch(() => undefined)
      },
    },
  )

  return {
    async handle(request, peer) {
      const answered = await oauth.handle(request, peer)
      if (answered) return answered
      if (new URL(request.url).pathname !== MCP_PATH) return undefined
      const resourceMetadataUrl = oauth.resourceMetadataUrl(request)
      let authInfo: AuthInfo
      try {
        authInfo = await verifyBearerToken(request.headers.get('authorization'), {
          verifier,
          requiredScopes: [MCP_SCOPE],
          resourceMetadataUrl,
        })
      } catch (error) {
        return bearerAuthChallengeResponse(error, { requiredScopes: [MCP_SCOPE], resourceMetadataUrl })
      }
      return handler.fetch(request, { authInfo })
    },
    store,
    async close() {
      tasks.close()
      await handler.close()
      store.close()
    },
  }
}
