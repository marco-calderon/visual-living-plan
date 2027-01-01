#!/usr/bin/env bun
/**
 * The private entry of the plan service. It is not a command for people or agents: the Mac app runs
 * it with the Bun it ships, and the service runs it to start or restart itself ([ADR 0059]).
 * Agents use the MCP servers.
 *
 *   dashboard --json [--keep-newer]    find or start the service, and print its address on one line
 *   registry [--port N] [--host HOST]  run the service in this process
 *   lan on|off                         restart the service with local network sharing on or off
 *   desktop state|configure --json {}  the app's config and what its setup offers
 *   skills list|install                the live-plan skill in agent harnesses
 *   --version
 *
 * [ADR 0059]: ../docs/architecture/decisions/0059-mcp-only.md
 */
import { fileURLToPath } from 'node:url'
import { isPidAlive } from './pid'
import {
  defaultRegistryHome,
  ensureRegistry,
  readPackageVersion,
  readRegistryLock,
  registryBindUrl,
  registryHealthy,
} from './registryClient'
import { DEFAULT_REGISTRY_PORT } from './registryConstants'

const entry = fileURLToPath(import.meta.url)

if (process.env.LIVE_PLAN_DAEMON === '1' && process.platform !== 'win32') {
  process.on('SIGHUP', () => {
    // Started detached. The process stays up when the client's terminal closes.
  })
  process.on('SIGPIPE', () => {
    // The parent closes its pipes when it exits.
  })
}

const USAGE = `This is the private entry of the Living Plan service. The Living Plan app runs it.
Agents use the MCP server: http://127.0.0.1:${DEFAULT_REGISTRY_PORT}/mcp on this computer, or the /mcp address of a Living Plan account.`

function getFlag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name)
  return index === -1 ? undefined : args[index + 1]
}

async function cmdDashboard(args: string[]): Promise<number> {
  const port = Number(getFlag(args, '--registry-port'))
  const registry = await ensureRegistry({
    entryFile: entry,
    port: Number.isFinite(port) && port > 0 ? port : undefined,
    keepNewer: args.includes('--keep-newer'),
  })
  // Both URLs are the address this machine dials.
  const service = registryBindUrl(registry)
  console.log(JSON.stringify({ url: new URL('/dashboard', service).href, service, version: registry.version }))
  return 0
}

async function cmdRegistry(args: string[]): Promise<number> {
  const { startRegistryServer } = await import('./registryService')
  const { lanSwitcher } = await import('./localSettingsRoutes')
  const home = defaultRegistryHome()
  const portFlag = getFlag(args, '--port')
  const port = portFlag ? Number(portFlag) : DEFAULT_REGISTRY_PORT
  const { chooseBindHost, readLanEnabled } = await import('./lanConfig')
  const host = chooseBindHost(getFlag(args, '--host'), await readLanEnabled(home))
  const version = await readPackageVersion(entry)
  const existing = await readRegistryLock(home)
  if (existing && existing.version === version && isPidAlive(existing.pid) && (await registryHealthy(registryBindUrl(existing)))) {
    console.log(`Living Plan service already running: ${existing.url}`)
    return 0
  }
  if (existing && isPidAlive(existing.pid) && (await registryHealthy(registryBindUrl(existing)))) {
    try {
      process.kill(existing.pid, 'SIGTERM')
    } catch {
      // The previous service already exited.
    }
    const started = Date.now()
    while (isPidAlive(existing.pid) && Date.now() - started < 1_500) {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 50))
    }
  }
  const registryPort = Number.isFinite(port) ? port : DEFAULT_REGISTRY_PORT
  const server = await startRegistryServer({
    home,
    host,
    port: registryPort,
    version,
    setLan: lanSwitcher(entry, home),
  })
  console.log(`Living Plan service: ${server.url}`)
  await new Promise<void>((resolveWait) => {
    const stop = () => resolveWait()
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
  })
  await server.close()
  return 0
}

async function main(): Promise<number> {
  const [command, ...args] = process.argv.slice(2)
  if (command === '--version' || command === '-v') {
    console.log(await readPackageVersion(entry))
    return 0
  }
  if (command === 'dashboard') return cmdDashboard(args)
  if (command === 'registry') return cmdRegistry(args)
  if (command === 'lan' && (args[0] === 'on' || args[0] === 'off')) {
    const { lanOff, lanOn } = await import('./lanCommand')
    return args[0] === 'on' ? lanOn(entry) : lanOff(entry)
  }
  if (command === 'skills') {
    const { cmdSkills } = await import('./desktopCommand')
    return cmdSkills(args)
  }
  if (command === 'desktop') {
    const { cmdDesktop } = await import('./desktopCommand')
    const { changelogDirectory } = await import('./changelog')
    return cmdDesktop(args, { version: await readPackageVersion(entry), changelogs: changelogDirectory(entry) })
  }
  console.error(USAGE)
  return 1
}

main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
