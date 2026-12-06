import {
  CLIENT_CAPABILITIES_META_KEY,
  ProtocolError,
  ProtocolErrorCode,
  type CallToolResult,
  type McpServer,
  type ServerContext,
} from '@modelcontextprotocol/server'
import { z } from 'zod'

/**
 * The MCP Tasks extension. The 2026-07-28 revision moved tasks out of the core protocol into this
 * extension: a server may answer a `tools/call` with a task handle when the request declares it in
 * its per-request client capabilities, and the client polls `tasks/get` for the result.
 * Shared by the service and the Worker, so it imports nothing from Node.
 */
export const TASKS_EXTENSION = 'io.modelcontextprotocol/tasks'
/** How often a client should poll a waiting task. */
export const TASK_POLL_MS = 2_000
/** How long a task stays readable after its wait would have timed out, so a slow poller still gets the result. */
export const TASK_GRACE_MS = 60 * 60 * 1000
/** Waits one agent can have running at once on one server. */
export const MAX_RUNNING_TASKS = 50

export type WaitTaskStatus = 'working' | 'completed' | 'cancelled'

/** A background `wait_for_events`, as both servers keep it. */
export type WaitTask = {
  id: string
  status: WaitTaskStatus
  createdAt: number
  updatedAt: number
  /** After this the task is gone and its id is refused. */
  expiresAt: number
  /** What `wait_for_events` would have returned, once the task is completed. */
  result?: CallToolResult
}

/** Reads, cancels, and answers for the tasks of the agent making this request. Undefined: no such task for it. */
export type WaitTaskBackend = {
  get(taskId: string): Promise<WaitTask | undefined>
  cancel(taskId: string): Promise<WaitTask | undefined>
}

/** Whether this request's client takes a task handle back from `tools/call`. Only a 2026-07-28 request carries the envelope. */
export function clientTakesTasks(ctx: ServerContext): boolean {
  const envelope = ctx.mcpReq.envelope as Record<string, unknown> | undefined
  const capabilities = envelope?.[CLIENT_CAPABILITIES_META_KEY] as { extensions?: Record<string, unknown> } | undefined
  const declared = capabilities?.extensions?.[TASKS_EXTENSION]
  return typeof declared === 'object' && declared !== null && !Array.isArray(declared)
}

/** A task id is the only thing that names a task, so it is long enough that no one can guess another. */
export function newTaskId(): string {
  const bytes = new Uint8Array(24)
  crypto.getRandomValues(bytes)
  let id = 'task_'
  for (const byte of bytes) id += byte.toString(16).padStart(2, '0')
  return id
}

function taskFields(task: WaitTask) {
  return {
    taskId: task.id,
    status: task.status,
    createdAt: new Date(task.createdAt).toISOString(),
    lastUpdatedAt: new Date(task.updatedAt).toISOString(),
    ttlMs: Math.max(0, task.expiresAt - task.createdAt),
    ...(task.status === 'working' ? { pollIntervalMs: TASK_POLL_MS, statusMessage: 'Waiting for the person' } : {}),
  }
}

/** The `CreateTaskResult` a tool returns in place of its result. The SDK passes `resultType` through on `tools/call`. */
export function createdTaskResult(task: WaitTask): CallToolResult {
  return { resultType: 'task', ...taskFields(task) } as unknown as CallToolResult
}

/** The `tasks/get` result: the task, with the tool result once it is completed. */
export function taskDetail(task: WaitTask): Record<string, unknown> {
  return {
    ...taskFields(task),
    ...(task.status === 'completed' && task.result ? { result: task.result } : {}),
  }
}

function notFound(): never {
  throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Failed to retrieve task: Task not found')
}

const taskIdParams = z.object({ taskId: z.string().min(1).max(200) })

/**
 * Advertise the tasks extension and answer `tasks/get`, `tasks/update`, and `tasks/cancel`. A task
 * another agent started reads as not found, so ids do not leak between agents.
 */
export function registerTaskMethods(server: McpServer, backend: WaitTaskBackend): void {
  server.server.registerCapabilities({ extensions: { [TASKS_EXTENSION]: {} } })
  server.server.setRequestHandler('tasks/get', { params: taskIdParams }, async ({ taskId }) => {
    const task = (await backend.get(taskId)) ?? notFound()
    return taskDetail(task)
  })
  // A wait never asks the client for input, so there is nothing to apply. The spec says to ignore
  // responses to requests that are not outstanding.
  server.server.setRequestHandler(
    'tasks/update',
    { params: taskIdParams.extend({ inputResponses: z.record(z.string(), z.unknown()).optional() }) },
    async ({ taskId }) => {
      ;(await backend.get(taskId)) ?? notFound()
      return {}
    },
  )
  server.server.setRequestHandler('tasks/cancel', { params: taskIdParams }, async ({ taskId }) => {
    ;(await backend.cancel(taskId)) ?? notFound()
    return {}
  })
}
