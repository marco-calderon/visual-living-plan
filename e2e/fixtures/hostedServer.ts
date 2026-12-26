import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
/** Every `vite build` points this at its own output, and `wrangler deploy` follows it. */
const deployConfig = join(root, '.wrangler/deploy/config.json')

const BUILD_SETTINGS = ['WORKERS_CI_BRANCH', 'POSTHOG_KEY', 'POSTHOG_REGION', 'POSTHOG_PROJECT_ID', 'POSTHOG_PERSONAL_API_KEY']

export type HostedServer = {
  url: string
  clientDir: string
  /** Everything the Worker printed so far. */
  output: () => string
  /** Runs SQL on the server's own database. */
  sql: (command: string) => Promise<void>
  stop: () => Promise<void>
}

/** Builds the hosted app with these build settings and serves it on local workerd, with its own migrated database. */
export async function startHostedServer(name: string, port: number, settings: Record<string, string>): Promise<HostedServer> {
  const env: NodeJS.ProcessEnv = { ...process.env }
  for (const setting of BUILD_SETTINGS) delete env[setting]
  const outDir = join(root, '.wrangler', `e2e-${name}`)
  const previousDeploy = existsSync(deployConfig) ? await readFile(deployConfig) : null
  try {
    // dist/client holds the local plan page the other specs are served, so this builds elsewhere.
    await run('node_modules/.bin/vite', ['build', '--outDir', outDir, '--logLevel', 'error'], { ...env, ...settings })
  } finally {
    if (previousDeploy) await writeFile(deployConfig, previousDeploy)
    else await rm(deployConfig, { force: true })
  }
  const stateDir = join(outDir, 'state')
  const wranglerEnv = { ...env, CI: '1', WRANGLER_SEND_METRICS: 'false' }
  const d1 = (...args: string[]) => run('node_modules/.bin/wrangler', ['d1', ...args, '--local', '--persist-to', stateDir], wranglerEnv)
  await d1('migrations', 'apply', 'living-plan')
  const child = spawn(
    'node_modules/.bin/wrangler',
    ['dev', '-c', join(outDir, 'server/wrangler.json'), '--persist-to', stateDir, '--ip', '127.0.0.1', '--port', String(port), '--var', 'BETTER_AUTH_SECRET:e2e-secret-at-least-32-characters-long'],
    { cwd: root, env: wranglerEnv, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  let output = ''
  const collect = (chunk: Buffer) => (output += String(chunk))
  child.stdout?.on('data', collect)
  child.stderr?.on('data', collect)
  await ready(child)
  return {
    url: `http://127.0.0.1:${port}`,
    clientDir: join(outDir, 'client'),
    output: () => output,
    sql: (command) => d1('execute', 'living-plan', '--command', command),
    stop: async () => {
      if (child.exitCode === null) {
        const exited = new Promise((done) => child.once('exit', done))
        child.kill('SIGTERM')
        await exited
      }
      await rm(outDir, { recursive: true, force: true })
    },
  }
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  const child = spawn(command, args, { cwd: root, env, stdio: ['ignore', 'ignore', 'pipe'] })
  let errors = ''
  child.stderr.on('data', (chunk: Buffer) => (errors += String(chunk)))
  return new Promise((done, fail) => {
    child.once('error', fail)
    child.once('exit', (code) => (code === 0 ? done() : fail(new Error(`${command} exited with ${code}\n${errors}`))))
  })
}

function ready(child: ChildProcess): Promise<void> {
  let output = ''
  return new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`the hosted app did not start\n${output}`)), 60_000)
    const read = (chunk: Buffer) => {
      output += String(chunk)
      if (!output.includes('Ready on')) return
      clearTimeout(timer)
      done()
    }
    child.stdout?.on('data', read)
    child.stderr?.on('data', read)
    child.once('exit', () => fail(new Error(`the hosted app exited\n${output}`)))
  })
}
