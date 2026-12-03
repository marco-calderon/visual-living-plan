import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { checkPlanSource, type PlanCheck } from './planCheckSource'

export type { PlanCheck }

/** `checkPlanSource` on a plan file. */
export async function checkPlanFile(file: string): Promise<PlanCheck> {
  return checkPlanSource(await readFile(resolve(file), 'utf8'), file)
}
