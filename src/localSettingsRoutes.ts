/**
 * What the Settings tab of a plan on this computer reads and changes on the service: the agents
 * signed in to the local MCP server, and local network sharing ([ADR 0059]). The Logs page is here too.
 *
 * Only a page on this computer may call these. With network sharing on, a phone can open plans, but
 * it cannot sign agents out, turn sharing off, read the sharing link, or open the Logs page.
 *
 * [ADR 0059]: ../docs/architecture/decisions/0059-mcp-only.md
 */
import { spawn } from 'node:child_process'
import { html, HttpError } from './http'
import { describeLan } from './lanCommand'
import { isLoopbackHost } from './localName'
import { renderLogsPage } from './logsPage'
import type { McpEndpoint } from './mcp/endpoint'
import { isLevel, listLogDays, listLogs } from './serviceLog'

const LOGS_SHOWN = 500

/** Restart the service with sharing on or off. The service cannot do it itself, because it stops. */
export type SetLan = (enabled: boolean) => void

/** Run `lan on|off` of the private entry in its own session, so it outlives the service it restarts. */
export function lanSwitcher(entryFile: string, home: string): SetLan {
  return (enabled) => {
    const child = spawn(process.execPath, [entryFile, 'lan', enabled ? 'on' : 'off'], {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, LIVE_PLAN_HOME: home, LIVE_PLAN_DAEMON: '' },
      windowsHide: true,
    })
    child.on('error', (error) => console.error(`Could not change network sharing: ${error.message}`))
    child.unref()
  }
}

// Elysia's type grows with each route. `registerPlanRoutes` takes the app the same way.
export function registerLocalSettingsRoutes(
  app: any,
  options: { home: string; mcp: McpEndpoint; peerOf: (request: Request) => string; setLan?: SetLan },
): void {
  const onThisComputer = (request: Request): void => {
    if (!isLoopbackHost(options.peerOf(request))) throw new HttpError(403, 'Open this on the computer that runs Living Plan.')
  }
  const lan = async () => {
    const { enabled, lanUrl, warning } = await describeLan(options.home)
    return { enabled, url: lanUrl === 'none' ? null : lanUrl, warning, canChange: options.setLan !== undefined }
  }
  app
    .get('/logs', async ({ request }: { request: Request }) => {
      onThisComputer(request)
      const query = new URL(request.url).searchParams
      const days = listLogDays()
      const day = days.find((value) => value === query.get('day')) ?? days[0]!
      const wanted = query.get('level')
      const level = isLevel(wanted) ? wanted : undefined
      return html(renderLogsPage({ logs: await listLogs({ day, level, limit: LOGS_SHOWN }), days, day, level, limit: LOGS_SHOWN }))
    })
    .get('/api/settings/agents', ({ request }: { request: Request }) => {
      onThisComputer(request)
      return { agents: options.mcp.store.listGrants() }
    })
    .delete('/api/settings/agents/:clientId', ({ request, params }: { request: Request; params: { clientId: string } }) => {
      onThisComputer(request)
      if (!options.mcp.store.revoke(params.clientId)) throw new HttpError(404, 'That agent is not signed in.')
      return { ok: true }
    })
    .get('/api/settings/lan', ({ request }: { request: Request }) => {
      onThisComputer(request)
      return lan()
    })
    .post('/api/settings/lan', ({ request, body }: { request: Request; body: unknown }) => {
      onThisComputer(request)
      const enabled = (body as { enabled?: unknown } | null)?.enabled
      if (typeof enabled !== 'boolean') throw new HttpError(400, 'enabled must be true or false')
      if (!options.setLan) throw new HttpError(501, 'This service cannot change network sharing.')
      options.setLan(enabled)
      return { ok: true }
    })
}
