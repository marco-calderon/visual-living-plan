/**
 * Before 3.0 the app's setup could write a `live-plan` launcher into a folder on the PATH. The
 * command is gone ([ADR 0059]), so the app deletes the launchers it wrote. A `live-plan` that
 * something else installed, such as npm, has no launcher mark and stays.
 *
 * [ADR 0059]: ../docs/architecture/decisions/0059-mcp-only.md
 */
import { readFile, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

const LAUNCHER_NAMES = ['live-plan', 'visual-living-plan']
/** A line only our launcher has. */
const LAUNCHER_MARK = 'Living Plan launcher'
/** A launcher is a few lines. Do not read a large program to look for the mark. */
const MAX_LAUNCHER_BYTES = 4096

/** The folders the launcher could go in. */
export function launcherDirs(home = homedir()): string[] {
  return [join(home, '.local', 'bin'), join(home, 'bin'), '/usr/local/bin', '/opt/homebrew/bin']
}

/** Delete our launchers in `dirs`. Returns the paths it deleted. */
export async function removeOldLaunchers(dirs = launcherDirs()): Promise<string[]> {
  const removed: string[] = []
  for (const dir of dirs) {
    for (const name of LAUNCHER_NAMES) {
      const path = join(dir, name)
      try {
        const info = await stat(path)
        if (!info.isFile() || info.size > MAX_LAUNCHER_BYTES) continue
        if (!(await readFile(path, 'utf8')).includes(LAUNCHER_MARK)) continue
        await rm(path)
        removed.push(path)
      } catch {
        // Not there, or not ours to change.
      }
    }
  }
  return removed
}
