import { readFile, stat } from 'node:fs/promises'
import { parsePlan } from './parse'
import { measureSteps, type PlanSteps, type ProgressPayload } from './planSteps'
import type { PlanRecord } from './processRecord'

type Measured = { path: string; key: string; steps: PlanSteps | null }

/** Reads the steps from a plan's file. The last reading is kept until the file changes. */
function fileSteps(): (record: PlanRecord) => Promise<PlanSteps | null> {
  const kept = new Map<string, Measured>()
  return async (record) => {
    const path = record.status === 'running' ? record.planPath : record.storedPath
    if (!path) return null
    // Which questions were answered is not in the file. When all were, every one reads as done.
    const answered = record.interactionTotal > 0 && record.interactionDone >= record.interactionTotal
    try {
      const key = `${(await stat(path)).mtimeMs}:${answered}`
      const last = kept.get(record.id)
      if (last?.path === path && last.key === key) return last.steps
      const plan = parsePlan(await readFile(path, 'utf8'), path, record.id)
      const steps = measureSteps(plan, answered ? plan.interactionIds : [])
      kept.set(record.id, { path, key, steps })
      return steps
    } catch {
      // The file is gone or does not parse. The plan is listed without steps.
      return null
    }
  }
}

/**
 * The plans of the local service's dashboard, each with its steps. `records` lists open plans first, then finished
 * runs, newest first, and each plan shows once. A plan this service does not hold open, and a run
 * saved before steps were, is measured from its file.
 */
export function localProgress(): (records: PlanRecord[], openSteps: (id: string) => PlanSteps | null) => Promise<ProgressPayload> {
  const read = fileSteps()
  return async (records, openSteps) => {
    const listed = new Map<string, PlanRecord>()
    for (const record of records) if (!listed.has(record.id)) listed.set(record.id, record)
    const plans = await Promise.all(
      [...listed.values()].map(async (record) => ({
        ...record,
        steps: (record.status === 'running' ? openSteps(record.id) : record.steps) ?? (await read(record)),
      })),
    )
    return { plans, measuring: 0 }
  }
}
