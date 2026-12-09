import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Run the packed CLI the way `bunx visual-living-plan` and `npm install -g` run it:
 * from the npm tarball, with production dependencies only.
 *
 * 1. `npm pack` the package (prepack builds dist/)
 * 2. Install the tarball in an empty folder with `--omit=dev`
 * 3. Run `--version`, then `check` on an example plan, which compiles the MDX
 *
 * A package that dist/ imports at run time but that sits in devDependencies
 * fails step 3 with "Cannot find module". Pass `--no-build` to pack the dist/
 * already built, without prepack.
 */

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const noBuild = process.argv.includes('--no-build')
const examplePlan = join(root, 'examples', 'component-showcase.plan.md')

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: 'utf8' })
  if (result.error || result.status !== 0) {
    console.error(`Failed: ${command} ${args.join(' ')}`)
    if (result.error) console.error(result.error.message)
    console.error(result.stdout)
    console.error(result.stderr)
    process.exit(result.status || 1)
  }
  return result.stdout.trim()
}

const work = mkdtempSync(join(tmpdir(), 'live-plan-packed-'))
try {
  const packArgs = ['pack', '--pack-destination', work, '--silent']
  if (noBuild) packArgs.push('--ignore-scripts')
  run('npm', packArgs, root)
  const tarball = readdirSync(work).find((name) => name.endsWith('.tgz'))
  if (!tarball) throw new Error('npm pack wrote no tarball')

  const project = join(work, 'project')
  run('mkdir', ['-p', project], work)
  writeFileSync(join(project, 'package.json'), '{"name":"packed-cli-check","private":true}\n')
  run('npm', ['install', '--omit=dev', '--no-audit', '--no-fund', join(work, tarball)], project)

  const cli = join(project, 'node_modules', '.bin', 'live-plan')
  console.log(`version: ${run(cli, ['--version'], project)}`)
  run(cli, ['check', examplePlan], project)
  console.log(`check: ${examplePlan} compiled with production dependencies only`)
} finally {
  rmSync(work, { recursive: true, force: true })
}
