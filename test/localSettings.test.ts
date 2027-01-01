import './logHome.ts'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { lanProtectedRequest } from '../src/lanAccess.ts'
import { describeLan } from '../src/lanCommand.ts'
import { writeFirewallRecord, writeLanEnabled } from '../src/lanConfig.ts'
import { oauthDatabasePath, openOAuthStore } from '../src/mcp/oauthStore.ts'
import { removeOldLaunchers } from '../src/oldLaunchers.ts'
import { ensureRegistry, registryBindUrl, registryHealthy, stopRegistry } from '../src/registryClient.ts'
import { readRegistryLock } from '../src/registryLock.ts'
import { startRegistryServer } from '../src/registryService.ts'
import { recordLog } from '../src/serviceLog.ts'

const entryFile = fileURLToPath(new URL('../src/cli.ts', import.meta.url))
const json = { 'content-type': 'application/json' }

async function tempHome(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'live-plan-settings-'))
}

async function signedInAgent(home: string): Promise<string> {
  const store = openOAuthStore(oauthDatabasePath(home))
  try {
    const client = await store.registerClient({ clientName: 'Test agent', redirectUris: ['http://127.0.0.1:5555/cb'] }, Date.now())
    await store.issueTokens(client.clientId, null, Date.now())
    return client.clientId
  } finally {
    store.close()
  }
}

test('Settings lists the agents signed in to this service and signs one out', async () => {
  const home = await tempHome()
  const clientId = await signedInAgent(home)
  const registry = await startRegistryServer({ home, port: 0, token: 'settings-token', advertise: false })
  const agents = async () => ((await (await fetch(`${registry.url}/api/settings/agents`)).json()) as { agents: { clientId: string; clientName: string }[] }).agents
  try {
    assert.deepEqual((await agents()).map((agent) => agent.clientName), ['Test agent'])
    const gone = await fetch(`${registry.url}/api/settings/agents/${clientId}`, { method: 'DELETE' })
    assert.equal(gone.status, 200)
    assert.deepEqual(await agents(), [])
    const again = await fetch(`${registry.url}/api/settings/agents/${clientId}`, { method: 'DELETE' })
    assert.equal(again.status, 404)
  } finally {
    await registry.close()
    await rm(home, { recursive: true, force: true })
  }
})

test('another device and another website cannot use the local settings', async () => {
  const home = await tempHome()
  const clientId = await signedInAgent(home)
  const switched: boolean[] = []
  const registry = await startRegistryServer({
    home,
    port: 0,
    token: 'settings-token',
    advertise: false,
    setLan: (enabled) => switched.push(enabled),
    resolvePeer: (request) => request.headers.get('x-test-peer') ?? '127.0.0.1',
  })
  const calls: [string, RequestInit][] = [
    ['/api/settings/agents', {}],
    [`/api/settings/agents/${clientId}`, { method: 'DELETE' }],
    ['/api/settings/lan', {}],
    ['/logs', {}],
    ['/api/settings/lan', { method: 'POST', body: '{"enabled":true}' }],
  ]
  try {
    for (const [path, init] of calls) {
      const phone = await fetch(`${registry.url}${path}`, { ...init, headers: { ...json, 'x-test-peer': '192.168.1.40' } })
      assert.ok(phone.status === 401 || phone.status === 403, `${init.method ?? 'GET'} ${path} answered ${phone.status}`)
      if (!init.method) continue
      const website = await fetch(`${registry.url}${path}`, { ...init, headers: { ...json, origin: 'https://example.com' } })
      assert.equal(website.status, 403)
    }
    assert.deepEqual(switched, [])
    const invalid = await fetch(`${registry.url}/api/settings/lan`, { method: 'POST', headers: json, body: '{"enabled":"yes"}' })
    assert.equal(invalid.status, 400)
  } finally {
    await registry.close()
    await rm(home, { recursive: true, force: true })
  }
})

test('Settings turns network sharing on and off, and the service comes back on the same port', { timeout: 40_000 }, async () => {
  const home = await tempHome()
  const lockWhere = async (host: (value: string) => boolean) => {
    const started = Date.now()
    while (Date.now() - started < 15_000) {
      const lock = await readRegistryLock(home)
      if (lock && host(lock.host) && (await registryHealthy(registryBindUrl(lock)))) return lock
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 100))
    }
    throw new Error('the service did not come back')
  }
  const lan = async (origin: string) => (await (await fetch(`${origin}/api/settings/lan`)).json()) as { enabled: boolean; canChange: boolean }
  try {
    const first = await ensureRegistry({ entryFile, home, port: 0 })
    const origin = registryBindUrl(first)
    assert.deepEqual([(await lan(origin)).enabled, (await lan(origin)).canChange], [false, true])

    const on = await fetch(`${origin}/api/settings/lan`, { method: 'POST', headers: json, body: '{"enabled":true}' })
    assert.equal(on.status, 200)
    const wide = await lockWhere((host) => host !== '127.0.0.1')
    assert.equal(wide.port, first.port)
    assert.equal((await lan(origin)).enabled, true)

    await fetch(`${origin}/api/settings/lan`, { method: 'POST', headers: json, body: '{"enabled":false}' })
    const back = await lockWhere((host) => host === '127.0.0.1')
    assert.equal(back.port, first.port)
    assert.equal((await lan(origin)).enabled, false)
  } finally {
    await stopRegistry(home)
    await rm(home, { recursive: true, force: true })
  }
})

test('the Agents page shows how to connect before any plan exists', async () => {
  const home = await tempHome()
  const registry = await startRegistryServer({ home, port: 0, token: 'settings-token', advertise: false })
  try {
    const response = await fetch(`${registry.url}/agents`)
    assert.equal(response.status, 200)
    const page = await response.text()
    for (const text of ['http://127.0.0.1:9477/mcp', 'claude mcp add', 'data-local-agents', 'data-local-lan', 'href="/logs"']) assert.ok(page.includes(text), text)
  } finally {
    await registry.close()
    await rm(home, { recursive: true, force: true })
  }
})

test('the Logs page filters by level and day, and shows a message as text', async () => {
  const home = await tempHome()
  const registry = await startRegistryServer({ home, port: 0, token: 'settings-token', advertise: false })
  const page = async (query = '') => (await fetch(`${registry.url}/logs${query}`)).text()
  try {
    await recordLog({ level: 'error', message: 'logs-page <b>failed</b>', detail: 'at line 4', source: 'server', echo: false })
    await recordLog({ level: 'warn', message: 'logs-page is slow', source: 'server', echo: false })
    const all = await page()
    assert.match(all, /logs-page &#60;b&#62;failed/)
    assert.match(all, /at line 4/)
    assert.match(all, /logs-page is slow/)
    const errors = await page('?level=error')
    assert.match(errors, /logs-page &#60;b&#62;failed/)
    assert.doesNotMatch(errors, /logs-page is slow/)
    // An empty level is All. A day without a file, or not a day, falls back to today.
    assert.match(await page('?level=&day=../../x'), /logs-page is slow/)
    await writeFile(join(process.env.LIVE_PLAN_LOG_HOME ?? '', 'registry', '2026-01-02.log'), '{"level":"error","message":"damaged","at":1e300}\n')
    const empty = await page('?day=2026-01-02')
    assert.match(empty, /value="2026-01-02" selected/)
    assert.match(empty, /No logs for this day/)
  } finally {
    await registry.close()
    await rm(home, { recursive: true, force: true })
  }
})

test('with sharing on, a device needs the link to read the logs, and its plan page can still report errors', () => {
  assert.equal(lanProtectedRequest('GET', '/logs'), true)
  assert.equal(lanProtectedRequest('GET', '/api/logs'), true)
  assert.equal(lanProtectedRequest('POST', '/api/logs'), false)
})

test('a firewall warning is not shown while sharing is off', async () => {
  const home = await tempHome()
  try {
    await writeFirewallRecord(home, { added: false, tool: 'none', port: 9477, rules: [], summary: 'Could not open the firewall', manual: 'sudo something' })
    assert.equal((await describeLan(home)).warning, null)
    await writeLanEnabled(home, true)
    assert.match((await describeLan(home)).warning ?? '', /firewall/)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('only the launchers our app wrote are deleted', async () => {
  const home = await tempHome()
  const ours = join(home, 'ours')
  const theirs = join(home, 'theirs')
  try {
    await mkdir(ours)
    await mkdir(theirs)
    await writeFile(join(ours, 'live-plan'), '#!/bin/sh\n# Living Plan launcher\nexec bun cli.js "$@"\n')
    await writeFile(join(theirs, 'live-plan'), '#!/usr/bin/env bun\nimport "./cli.js"\n')
    assert.deepEqual(await removeOldLaunchers([ours, theirs, join(home, 'missing')]), [join(ours, 'live-plan')])
    assert.equal(existsSync(join(ours, 'live-plan')), false)
    assert.equal(existsSync(join(theirs, 'live-plan')), true)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
