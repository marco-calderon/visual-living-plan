import { TASKS_EXTENSION } from '../src/mcp/waitTasks.ts'

/**
 * One MCP 2026-07-28 request by hand, the way a client with the tasks extension sends it. The SDK
 * client refuses a `resultType: "task"` answer, so the tests speak the wire themselves.
 */
export type RpcAnswer = { result?: any; error?: { code: number; message: string } }

let nextId = 1

export async function rpc(
  fetcher: (request: Request) => Promise<Response>,
  url: string,
  token: string,
  method: string,
  params: Record<string, unknown>,
  options: { tasks?: boolean } = {},
): Promise<RpcAnswer> {
  const name = method === 'tools/call' ? params.name : params.taskId
  const response = await fetcher(
    new Request(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-protocol-version': '2026-07-28',
        'mcp-method': method,
        ...(typeof name === 'string' ? { 'mcp-name': name } : {}),
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: nextId++,
        method,
        params: {
          ...params,
          _meta: {
            'io.modelcontextprotocol/protocolVersion': '2026-07-28',
            'io.modelcontextprotocol/clientInfo': { name: 'tasks-test', version: '1.0.0' },
            'io.modelcontextprotocol/clientCapabilities': options.tasks === false ? {} : { extensions: { [TASKS_EXTENSION]: {} } },
          },
        },
      }),
    }),
  )
  const body = await response.text()
  const data = body
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)) as RpcAnswer & { id?: unknown })
    .find((message) => 'result' in message || 'error' in message)
  if (!data) throw new Error(`No JSON-RPC answer (HTTP ${response.status}): ${body.slice(0, 300)}`)
  return data
}

/** The JSON a tool put in its first text block. */
export function resultJson(result: { content?: Array<{ text?: string }> }): any {
  return JSON.parse(result.content?.[0]?.text ?? 'null')
}

/** Poll `tasks/get` until the task leaves `working`, as a client honoring `pollIntervalMs` would (faster here). */
export async function settleTask(
  get: () => Promise<RpcAnswer>,
  timeoutMs = 5_000,
): Promise<any> {
  const until = Date.now() + timeoutMs
  for (;;) {
    const answer = await get()
    if (answer.error) throw new Error(answer.error.message)
    if (answer.result.status !== 'working') return answer.result
    if (Date.now() > until) throw new Error('The task is still working')
    await new Promise((settle) => setTimeout(settle, 50))
  }
}
