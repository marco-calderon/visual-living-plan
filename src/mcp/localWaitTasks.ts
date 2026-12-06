import type { CallToolResult } from '@modelcontextprotocol/server'
import type { PlanSession } from '../planSession'
import type { PlanSubmissionEvent } from '../types'
import { waitForSubmissions } from './planTools'
import { MAX_RUNNING_TASKS, TASK_GRACE_MS, newTaskId, type WaitTask, type WaitTaskBackend } from './waitTasks'

type LocalTask = WaitTask & {
  owner: string
  session: PlanSession
  controller: AbortController
  /** Submissions in the result that are not marked delivered yet. They are marked when `tasks/get` hands them over. */
  unacked: string[]
}

/**
 * Background `wait_for_events` calls on the plan service, for agents whose client speaks the MCP
 * tasks extension. The wait runs here while the agent polls, so the page shows the agent connected
 * the whole time. Tasks live in memory: a service restart forgets them, and what they were waiting
 * for stays queued for the next wait.
 */
export class LocalWaitTasks {
  private readonly tasks = new Map<string, LocalTask>()

  /**
   * Start waiting and return the task at once. `finish` turns what the wait got into the tool
   * result, as a blocking call would have returned it.
   */
  start(
    session: PlanSession,
    owner: string,
    timeoutMs: number,
    finish: (events: PlanSubmissionEvent[], closed: boolean) => CallToolResult,
  ): WaitTask {
    this.prune()
    let running = 0
    for (const task of this.tasks.values()) if (task.owner === owner && task.status === 'working') running += 1
    if (running >= MAX_RUNNING_TASKS) throw new Error(`${MAX_RUNNING_TASKS} waits are already running. Cancel one or wait for one to finish.`)
    const now = Date.now()
    const task: LocalTask = {
      id: newTaskId(),
      status: 'working',
      createdAt: now,
      updatedAt: now,
      expiresAt: now + timeoutMs + TASK_GRACE_MS,
      owner,
      session,
      controller: new AbortController(),
      unacked: [],
    }
    this.tasks.set(task.id, task)
    void waitForSubmissions(session, timeoutMs, task.controller.signal, undefined, false)
      .then(({ events, closed }) => {
        if (task.status !== 'working') return
        task.result = finish(events, closed)
        task.unacked = closed ? [] : events.map((event) => event.id)
        task.status = 'completed'
        task.updatedAt = Date.now()
      })
      .catch((error: unknown) => {
        if (task.status !== 'working') return
        task.result = {
          content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
          isError: true,
        }
        task.status = 'completed'
        task.updatedAt = Date.now()
      })
    return task
  }

  /** The tasks methods for one agent. Another agent's task reads as not found. */
  backend(owner: string): WaitTaskBackend {
    return {
      get: async (taskId) => {
        const task = this.find(taskId, owner)
        if (task && task.unacked.length > 0) {
          // Handed over now, so a batch no one fetched before the task expired is not lost.
          const ids = task.unacked
          task.unacked = []
          try {
            task.session.acknowledgeEvents({ ids })
          } catch {
            // The plan closed since. Nothing is left to mark.
          }
        }
        return task
      },
      cancel: async (taskId) => {
        const task = this.find(taskId, owner)
        if (task?.status === 'working') {
          task.status = 'cancelled'
          task.updatedAt = Date.now()
          // The wait stops and leaves what it got queued for the next one.
          task.controller.abort()
        }
        return task
      },
    }
  }

  /** Stop every wait. The service is shutting down. */
  close(): void {
    for (const task of this.tasks.values()) task.controller.abort()
    this.tasks.clear()
  }

  private find(taskId: string, owner: string): LocalTask | undefined {
    this.prune()
    const task = this.tasks.get(taskId)
    return task && task.owner === owner ? task : undefined
  }

  private prune(): void {
    const now = Date.now()
    for (const [id, task] of this.tasks) {
      if (task.expiresAt > now) continue
      task.controller.abort()
      this.tasks.delete(id)
    }
  }
}
