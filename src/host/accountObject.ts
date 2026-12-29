import { DurableObject } from 'cloudflare:workers'
import { SOCKET_PING, SOCKET_PONG } from '../socketPing'

/** Open pages one account can keep connected. The oldest page gives its place to a new one. */
export const ACCOUNT_PAGES_LIMIT = 50

/** Tells a page to ask for the changes. It has no plan data, so an old socket cannot show any. */
export const PLANS_CHANGED = JSON.stringify({ event: 'plans' })

/** The page was replaced by a newer one, and must not connect again by itself. */
export const REPLACED_CODE = 4000

const OPEN = 1

/**
 * One for each account. It holds a WebSocket to every open dashboard and Progress page, and tells
 * them when a plan of the account changed
 * ([ADR 0054](../../docs/architecture/decisions/0054-live-plan-list.md)). It stores nothing, and
 * sleeps while the sockets stay open.
 */
export class AccountObject extends DurableObject {
  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(SOCKET_PING, SOCKET_PONG))
  }

  /** Only the Worker calls this, after it checked the account. */
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') return this.openPage()
    if (request.method === 'POST' && new URL(request.url).pathname === '/changed') {
      this.publish()
      return new Response(null, { status: 204 })
    }
    return new Response('Not found', { status: 404 })
  }

  private openPage(): Response {
    const open = this.ctx.getWebSockets().filter((socket) => socket.readyState === OPEN)
    // getWebSockets gives no order, so each socket keeps the time it connected.
    const oldest = open.sort((a, b) => connectedAt(a) - connectedAt(b)).slice(0, Math.max(0, open.length - ACCOUNT_PAGES_LIMIT + 1))
    for (const socket of oldest) close(socket, REPLACED_CODE, 'replaced')
    const pair = new WebSocketPair()
    this.ctx.acceptWebSocket(pair[1])
    pair[1].serializeAttachment(Date.now())
    return new Response(null, { status: 101, webSocket: pair[0] })
  }

  private publish(): void {
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(PLANS_CHANGED)
      } catch {
        // A socket can close between the list and the send.
      }
    }
  }

  async webSocketClose(socket: WebSocket, code: number, reason: string): Promise<void> {
    close(socket, code, reason)
  }
}

function connectedAt(socket: WebSocket): number {
  return Number(socket.deserializeAttachment()) || 0
}

function close(socket: WebSocket, code: number, reason: string): void {
  try {
    socket.close(code, reason)
  } catch {
    // Already closed, or a code that only the runtime may use.
  }
}
