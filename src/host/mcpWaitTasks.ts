import type { CallToolResult } from '@modelcontextprotocol/server'
import {
  MAX_RUNNING_TASKS,
  TASK_GRACE_MS,
  newTaskId,
  type WaitTask,
  type WaitTaskBackend,
  type WaitTaskStatus,
} from '../mcp/waitTasks'
import { ExpectedError, reportError } from './reportError'

/**
 * Background `wait_for_events` calls on the hosted server. A Worker cannot hold a wait open between
 * requests, so a task is a row in D1 and each `tasks/get` looks at the plan once: what the person
 * submitted since completes the task, and so does the deadline passing.
 */
export const MCP_WAIT_TASKS_SQL = [
  `CREATE TABLE IF NOT EXISTS mcp_wait_tasks (
    task_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    plan_id TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('working', 'completed', 'cancelled')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    deadline INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    result TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS mcp_wait_tasks_user ON mcp_wait_tasks (user_id, status)`,
]

const ensured = new WeakSet<object>()

/** Made on first use, like the OAuth tables: Workers Builds does not run D1 migrations. */
async function ensureWaitTasks(db: D1Database): Promise<void> {
  if (ensured.has(db)) return
  for (const sql of MCP_WAIT_TASKS_SQL) await db.prepare(sql).run()
  ensured.add(db)
}

type TaskRow = {
  task_id: string
  user_id: string
  plan_id: string
  status: WaitTaskStatus
  created_at: number
  updated_at: number
  deadline: number
  expires_at: number
  result: string | null
}

function toTask(row: TaskRow): WaitTask {
  return {
    id: row.task_id,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    expiresAt: row.expires_at,
    ...(row.result ? { result: JSON.parse(row.result) as CallToolResult } : {}),
  }
}

/**
 * Look at the plan once. Returns the tool result when the wait is over: something arrived, the plan
 * closed, or `timedOut` is true. `deliver` marks what arrived delivered; it runs only for the poll
 * that stores the result. Null while there is still nothing.
 */
export type PollPlan = (
  planId: string,
  timedOut: boolean,
) => Promise<{ result: CallToolResult; deliver?: () => Promise<void> } | null>

/** Record a new wait for `planId` and return the task at once. */
export async function startHostedWait(db: D1Database, userId: string, planId: string, timeoutMs: number): Promise<WaitTask> {
  await ensureWaitTasks(db)
  const now = Date.now()
  await db.prepare('DELETE FROM mcp_wait_tasks WHERE expires_at <= ?').bind(now).run()
  const running = await db
    // A task past its deadline that no one polled is over, even while its row still says working.
    .prepare(`SELECT COUNT(*) AS count FROM mcp_wait_tasks WHERE user_id = ? AND status = 'working' AND deadline > ?`)
    .bind(userId, now)
    .first<{ count: number }>()
  if ((running?.count ?? 0) >= MAX_RUNNING_TASKS) {
    throw new ExpectedError(`${MAX_RUNNING_TASKS} waits are already running. Cancel one or wait for one to finish.`)
  }
  const task: WaitTask = { id: newTaskId(), status: 'working', createdAt: now, updatedAt: now, expiresAt: now + timeoutMs + TASK_GRACE_MS }
  await db
    .prepare(
      `INSERT INTO mcp_wait_tasks (task_id, user_id, plan_id, status, created_at, updated_at, deadline, expires_at) VALUES (?, ?, ?, 'working', ?, ?, ?, ?)`,
    )
    .bind(task.id, userId, planId, now, now, now + timeoutMs, task.expiresAt)
    .run()
  return task
}

/** The tasks methods for one account. A task another account started reads as not found. */
export function hostedTaskBackend(db: D1Database, userId: string, poll: PollPlan): WaitTaskBackend {
  const read = async (taskId: string): Promise<TaskRow | undefined> => {
    await ensureWaitTasks(db)
    const row = await db.prepare('SELECT * FROM mcp_wait_tasks WHERE task_id = ?').bind(taskId).first<TaskRow>()
    if (!row || row.user_id !== userId || row.expires_at <= Date.now()) return undefined
    return row
  }

  return {
    async get(taskId) {
      const row = await read(taskId)
      if (!row) return undefined
      if (row.status !== 'working') return toTask(row)
      const now = Date.now()
      let outcome: Awaited<ReturnType<PollPlan>>
      try {
        outcome = await poll(row.plan_id, now >= row.deadline)
      } catch (error) {
        reportError('MCP background wait failed', error)
        outcome = { result: { content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }], isError: true } }
      }
      if (!outcome) return toTask(row)
      const result = JSON.stringify(outcome.result)
      const finished = await db
        .prepare(`UPDATE mcp_wait_tasks SET status = 'completed', result = ?, updated_at = ? WHERE task_id = ? AND status = 'working'`)
        .bind(result, now, taskId)
        .run()
      // Another poll finished it first, or it was cancelled meanwhile: what that one stored is the
      // answer, and what this poll saw stays queued for the next wait.
      if (!finished.meta.changes) return toTask((await read(taskId)) ?? row)
      // Marked only once the result is stored, so a batch is never delivered without a task holding it.
      await outcome.deliver?.().catch(() => undefined)
      return toTask({ ...row, status: 'completed', result, updated_at: now })
    },
    async cancel(taskId) {
      const row = await read(taskId)
      if (!row) return undefined
      if (row.status !== 'working') return toTask(row)
      const now = Date.now()
      await db
        .prepare(`UPDATE mcp_wait_tasks SET status = 'cancelled', updated_at = ? WHERE task_id = ? AND status = 'working'`)
        .bind(now, taskId)
        .run()
      return toTask((await read(taskId)) ?? row)
    },
  }
}
