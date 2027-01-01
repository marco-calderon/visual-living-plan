import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
  type OAuthClientProvider,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from '@modelcontextprotocol/client'
import { allowedRedirectUri, redirectMatches } from '../src/mcp/oauthServer.ts'
import { TASKS_EXTENSION } from '../src/mcp/waitTasks.ts'
import { resultJson, rpc, settleTask } from './mcpTasksRpc.ts'
import { startRegistryServer, type RegistryServer } from '../src/registryService.ts'

const REDIRECT = 'http://127.0.0.1:33418/callback'

type Service = { registry: RegistryServer; home: string; plan: string; opened: string[] }

async function startService(options: { home?: string; peer?: string } = {}): Promise<Service> {
  const home = options.home ?? (await mkdtemp(join(tmpdir(), 'live-plan-mcp-')))
  const plan = join(home, 'rate-limit.plan.md')
  await copyFile(resolve('examples/rate-limit.plan.md'), plan)
  const opened: string[] = []
  const registry = await startRegistryServer({
    home,
    port: 0,
    token: 'test-token-value',
    advertise: false,
    version: '9.9.9',
    // Like the service: a page opens the first time only, and says where.
    openPage: async (url) => {
      if (opened.includes(url)) return null
      opened.push(url)
      return 'app' as const
    },
    ...(options.peer ? { resolvePeer: () => options.peer ?? null } : {}),
  })
  return { registry, home, plan, opened }
}

async function stopService(service: Service, removeHome = true): Promise<void> {
  await service.registry.close()
  if (removeHome) await rm(service.home, { recursive: true, force: true })
}

function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url')
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }
}

async function registerClient(origin: string, redirectUris: string[] = [REDIRECT]): Promise<Response> {
  return fetch(`${origin}/oauth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Test agent', redirect_uris: redirectUris, token_endpoint_auth_method: 'none' }),
  })
}

/** Open the consent page and press a button on it, as the person would. Returns the redirect it sends. */
async function answerConsent(authorizationUrl: URL | string, decision: 'allow' | 'deny'): Promise<URL> {
  const pageResponse = await fetch(authorizationUrl, { redirect: 'manual' })
  assert.equal(pageResponse.status, 200, await pageResponse.clone().text())
  assert.equal(pageResponse.headers.get('x-frame-options'), 'DENY')
  // no-referrer makes a browser send Origin: null on Allow, which the service refuses as cross-site.
  assert.equal(pageResponse.headers.get('referrer-policy'), 'same-origin')
  const html = await pageResponse.text()
  const requestId = /name="request" value="([^"]+)"/.exec(html)?.[1]
  assert.ok(requestId, 'consent page carries a request id')
  const url = new URL(authorizationUrl)
  const answered = await fetch(`${url.origin}/oauth/authorize`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', origin: url.origin },
    body: new URLSearchParams({ request: requestId, decision }).toString(),
  })
  assert.equal(answered.status, 303)
  return new URL(answered.headers.get('location') ?? '')
}

/** Register, allow, and trade the code, by hand. */
async function signIn(origin: string): Promise<{ clientId: string; accessToken: string; refreshToken: string }> {
  const registered = (await (await registerClient(origin)).json()) as { client_id: string }
  const { verifier, challenge } = pkce()
  const authorize = new URL(`${origin}/oauth/authorize`)
  authorize.search = new URLSearchParams({
    response_type: 'code',
    client_id: registered.client_id,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'xyz',
    resource: `${origin}/mcp`,
  }).toString()
  const back = await answerConsent(authorize, 'allow')
  const code = back.searchParams.get('code') ?? ''
  const tokens = await fetch(`${origin}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: REDIRECT,
      client_id: registered.client_id,
      code_verifier: verifier,
    }).toString(),
  })
  assert.equal(tokens.status, 200)
  const body = (await tokens.json()) as { access_token: string; refresh_token: string }
  return { clientId: registered.client_id, accessToken: body.access_token, refreshToken: body.refresh_token }
}

/** An in-memory OAuth client, the shape an agent's MCP client keeps on disk. */
class TestAuthProvider implements OAuthClientProvider {
  client?: StoredOAuthClientInformation
  saved?: StoredOAuthTokens
  verifier = ''
  callback = new URLSearchParams()
  discovery: unknown
  get redirectUrl() {
    return REDIRECT
  }
  get clientMetadata() {
    return {
      client_name: 'SDK test agent',
      redirect_uris: [REDIRECT],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }
  }
  clientInformation() {
    return this.client
  }
  saveClientInformation(info: StoredOAuthClientInformation) {
    this.client = info
  }
  tokens() {
    return this.saved
  }
  saveTokens(tokens: StoredOAuthTokens) {
    this.saved = tokens
  }
  async redirectToAuthorization(url: URL) {
    const back = await answerConsent(url, 'allow')
    this.callback = back.searchParams
  }
  saveCodeVerifier(verifier: string) {
    this.verifier = verifier
  }
  codeVerifier() {
    return this.verifier
  }
  saveDiscoveryState(state: unknown) {
    this.discovery = state
  }
  discoveryState() {
    return this.discovery as never
  }
}

function toolJson(result: unknown): any {
  const content = (result as { content: Array<{ type: string; text: string }> }).content
  return JSON.parse(content[0]?.text ?? 'null')
}

async function connected(endpoint: URL, auth: TestAuthProvider, mode: 'auto' | 'legacy'): Promise<Client> {
  const client = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode } })
  await client.connect(new StreamableHTTPClientTransport(endpoint, { authProvider: auth }))
  return client
}

test('MCP endpoint refuses a request without a token and points to its metadata', async () => {
  const service = await startService()
  try {
    const origin = service.registry.url
    const refused = await fetch(`${origin}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    assert.equal(refused.status, 401)
    const challenge = refused.headers.get('www-authenticate') ?? ''
    assert.match(challenge, /^Bearer /)
    assert.match(challenge, new RegExp(`resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"`))

    const resource = (await (await fetch(`${origin}/.well-known/oauth-protected-resource/mcp`)).json()) as Record<string, unknown>
    assert.equal(resource.resource, `${origin}/mcp`)
    assert.deepEqual(resource.authorization_servers, [origin])

    const server = (await (await fetch(`${origin}/.well-known/oauth-authorization-server`)).json()) as Record<string, unknown>
    assert.equal(server.issuer, origin)
    assert.deepEqual(server.code_challenge_methods_supported, ['S256'])
    assert.equal(server.registration_endpoint, `${origin}/oauth/register`)

    const forged = await fetch(`${origin}/mcp`, {
      method: 'POST',
      headers: { authorization: 'Bearer lpa_not-a-real-token', 'content-type': 'application/json' },
      body: '{}',
    })
    assert.equal(forged.status, 401)
  } finally {
    await stopService(service)
  }
})

// Three of its waits run to their one-second end, so on a busy computer it needs more than the usual 5 seconds.
test('an agent signs in with OAuth and drives a plan with the plan tools over MCP 2026-07-28', { timeout: 30_000 }, async () => {
  const service = await startService()
  const endpoint = new URL(`${service.registry.url}/mcp`)
  const auth = new TestAuthProvider()
  try {
    const first = new Client({ name: 'test', version: '1.0.0' }, { versionNegotiation: { mode: 'auto' } })
    const transport = new StreamableHTTPClientTransport(endpoint, { authProvider: auth })
    await assert.rejects(first.connect(transport), (error) => error instanceof UnauthorizedError)
    assert.ok(auth.callback.get('code'), 'the consent page handed back a code')
    await transport.finishAuth(auth.callback)
    assert.ok(auth.saved?.access_token.startsWith('lpa_'))

    const client = await connected(endpoint, auth, 'auto')
    assert.equal(client.getNegotiatedProtocolVersion(), '2026-07-28')
    const { tools } = await client.listTools()
    assert.deepEqual(tools.map((tool) => tool.name).sort(), [
      'close_plan',
      'list_plans',
      'list_projects',
      'plan_format',
      'reply_to_comment',
      'serve_plan',
      'set_mode',
      'update_run',
      'wait_for_events',
    ])
    const setMode = tools.find((tool) => tool.name === 'set_mode')?.inputSchema.properties as Record<string, { enum?: string[] }>
    assert.deepEqual(Object.keys(setMode).sort(), ['mode', 'plan'])
    assert.deepEqual(setMode.mode?.enum, ['review', 'watch'])

    // A plan with an error is refused: no page opens and the plan is not on the service.
    const broken = join(dirname(service.plan), 'broken.plan.md')
    await writeFile(broken, '# No workflow\n\nJust text.\n')
    const refused = await client.callTool({ name: 'serve_plan', arguments: { plan: broken } })
    assert.equal(refused.isError, true)
    assert.match(JSON.stringify(refused.content), /was not served.*requires a workflow block/)
    assert.deepEqual(service.opened, [])
    const absent = await client.callTool({ name: 'wait_for_events', arguments: { plan: broken, timeout_seconds: 1 } })
    assert.match(JSON.stringify(absent.content), /not open/)

    const relative = await client.callTool({ name: 'serve_plan', arguments: { plan: 'rate-limit.plan.md' } })
    assert.equal(relative.isError, true)

    const notOpen = await client.callTool({ name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 1 } })
    assert.equal(notOpen.isError, true)

    const served = toolJson(await client.callTool({ name: 'serve_plan', arguments: { plan: service.plan } }))
    assert.match(served.url, /\/plans\/[a-f0-9]{24}\/$/)
    assert.deepEqual(service.opened, [served.url])
    assert.equal(served.opened, 'app', 'the agent hears where the page opened')
    const again = toolJson(await client.callTool({ name: 'serve_plan', arguments: { plan: service.plan } }))
    assert.equal(again.opened, undefined, 'a page opened before does not open again')

    const quiet = toolJson(await client.callTool({ name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 1 } }))
    assert.deepEqual(quiet.events, [])
    assert.equal(quiet.timedOut, true)

    // The person answers while the agent waits.
    const waiting = client.callTool({ name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 30 } })
    await new Promise((settle) => setTimeout(settle, 300))
    const page = (await (await fetch(`${service.registry.url}/api/plans`)).json()) as { plans: Array<{ agentConnected?: boolean }> }
    assert.equal(page.plans[0]?.agentConnected, true, 'the page shows the waiting agent')
    const answered = await fetch(new URL('api/interactions/fail-mode', served.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'choice', id: 'fail-mode', optionId: 'open', label: 'Fail open' }),
    })
    assert.equal(answered.status, 200)
    const heard = toolJson(await waiting)
    assert.equal(heard.events.length, 1)
    assert.equal(heard.events[0].event, 'interaction')
    assert.equal(heard.events[0].data.optionId, 'open')

    // Delivered once: the next wait does not repeat it.
    const after = toolJson(await client.callTool({ name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 1 } }))
    assert.deepEqual(after.events, [])

    // A comment that arrived between waits is waiting at the next call.
    const commented = await fetch(new URL('api/comments', served.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ partId: 'callout:redis-dependency/label', kind: 'label', text: 'Call out the fail-open choice' }),
    })
    assert.equal(commented.status, 200)
    const comment = toolJson(await client.callTool({ name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 5 } }))
    assert.equal(comment.events[0].event, 'comment')
    const commentId = comment.events[0].data.id as string

    // An older skill's keep_open is refused, so the comment is not closed by mistake.
    const legacyReply = await client
      .callTool({ name: 'reply_to_comment', arguments: { plan: service.plan, comment_id: commentId, text: 'Which one?', keep_open: true } })
      .catch((error: unknown) => ({ isError: true, content: String(error) }))
    assert.equal(legacyReply.isError, true)
    assert.match(JSON.stringify(legacyReply.content), /keep_open/)
    const asked = toolJson(
      await client.callTool({ name: 'reply_to_comment', arguments: { plan: service.plan, comment_id: commentId, text: 'Which one?', outcome: 'open' } }),
    )
    assert.equal(asked.outcome, 'open')
    const between = (await (await fetch(new URL('api/plan', served.url))).json()) as { comments: Array<{ id: string; addressedAt: number | null }> }
    assert.equal(between.comments.find((entry) => entry.id === commentId)?.addressedAt ?? null, null)

    const replied = toolJson(
      await client.callTool({ name: 'reply_to_comment', arguments: { plan: service.plan, comment_id: commentId, text: 'Done' } }),
    )
    assert.equal(replied.outcome, 'implemented')
    const state = (await (await fetch(new URL('api/plan', served.url))).json()) as {
      comments: Array<{ id: string; addressedAt: number | null; replies?: Array<{ text: string }> }>
    }
    const stored = state.comments.find((entry) => entry.id === commentId)
    assert.ok(stored?.addressedAt)
    assert.deepEqual(stored?.replies?.map((reply) => reply.text), ['Which one?', 'Done'])

    // A custom diagram is drawn over the plan's own steps. A run started by hand locks the page until it stops.
    const run = (args: Record<string, unknown>) => client.callTool({ name: 'update_run', arguments: { plan: service.plan, ...args } })
    const planned = toolJson(await run({ action: 'update' })).steps as Array<{ id: string; status: string }>
    assert.ok(planned.length > 1)
    const drawn = toolJson(
      await run({
        action: 'update',
        graph: { nodes: [{ id: 'load-test', label: 'Load test', status: 'active' }], edges: [{ from: planned[0]?.id, to: 'load-test' }, { from: 'load-test', to: 'gone' }] },
      }),
    )
    assert.equal(drawn.running, false)
    assert.deepEqual(drawn.steps, [...planned, { id: 'load-test', status: 'active' }])
    assert.deepEqual(drawn.edges_not_drawn, ['load-test -> gone'])
    assert.equal((await run({ action: 'update', graph: { nodes: [{ id: 'a' }, { id: 'a' }] } }).catch(() => ({ isError: true }))).isError, true)
    const execution = async () => ((await (await fetch(new URL('api/plan', served.url))).json()) as { execution: { active: boolean; step?: string; graph?: { nodes: unknown[] } } }).execution
    assert.equal(toolJson(await run({ action: 'start', step: 'Load test' })).running, true)
    const live = await execution()
    assert.deepEqual([live.active, live.step, live.graph?.nodes.length], [true, 'Load test', 1])
    assert.equal(toolJson(await run({ action: 'stop' })).running, false)
    assert.equal((await execution()).graph?.nodes.length, 1, 'the last diagram stays')
    assert.deepEqual(toolJson(await run({ action: 'update', graph: { nodes: [] } })).steps, planned)

    const mode = toolJson(await client.callTool({ name: 'set_mode', arguments: { plan: service.plan, mode: 'review' } }))
    assert.equal(mode.mode, 'review')
    assert.equal(mode.iteration, 1)
    const iterate = await fetch(new URL('api/review', served.url), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision: 'iterate' }),
    })
    assert.equal(iterate.status, 200)
    const unread = await client.callTool({ name: 'set_mode', arguments: { plan: service.plan, mode: 'review' } })
    assert.equal(unread.isError, true)
    await client.callTool({ name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 5 } })
    // An agent with an older skill still sends the round. It is ignored: the plan counts.
    const second = toolJson(await client.callTool({ name: 'set_mode', arguments: { plan: service.plan, mode: 'review', iteration: 9 } }))
    assert.equal(second.iteration, 2)

    const closed = toolJson(await client.callTool({ name: 'close_plan', arguments: { plan: service.plan } }))
    assert.equal(closed.ok, true)
    const gone = await client.callTool({ name: 'set_mode', arguments: { plan: service.plan, mode: 'watch' } })
    assert.equal(gone.isError, true)

    // A 2025-era client uses the same token.
    const legacy = await connected(endpoint, auth, 'legacy')
    assert.notEqual(legacy.getNegotiatedProtocolVersion(), '2026-07-28')
    assert.equal((await legacy.listTools()).tools.length, 9)
    await legacy.close()
    await client.close()
  } finally {
    await stopService(service)
  }
})

test('list_plans gives the plans on this computer with their steps', async () => {
  const service = await startService()
  const endpoint = new URL(`${service.registry.url}/mcp`)
  const { accessToken } = await signIn(service.registry.url)
  const client = new Client({ name: 'test', version: '1.0.0' })
  try {
    await client.connect(new StreamableHTTPClientTransport(endpoint, { requestInit: { headers: { authorization: `Bearer ${accessToken}` } } }))
    const list = async (args: Record<string, unknown> = {}) => toolJson(await client.callTool({ name: 'list_plans', arguments: args }))
    const ids = (listed: { plans: Array<{ id: string }> }) => listed.plans.map((plan) => plan.id)
    assert.equal((await client.listTools()).tools.find((tool) => tool.name === 'list_plans')?.annotations?.readOnlyHint, true)
    assert.deepEqual(await list(), { projects: [], plans: [], left_out: 0 })

    const step = (name: string, project: string) =>
      `---\ntitle: ${name}\nproject: ${project}\n---\n# ${name}\n\n<phase id="one" title="One" status="done">\nWork.\n</phase>\n\n<workflow id="path" title="Path">\n\`\`\`workflow\none | One | one\n\`\`\`\n</workflow>\n`
    const serve = async (file: string, source: string) => {
      const plan = join(service.home, file)
      await writeFile(plan, source)
      return toolJson(await client.callTool({ name: 'serve_plan', arguments: { plan } })) as { id: string; url: string }
    }
    const asking = toolJson(await client.callTool({ name: 'serve_plan', arguments: { plan: service.plan } })) as { id: string; url: string }
    const shed = await serve('shed.plan.md', step('Shed', 'Garden'))
    const deleted = await serve('gone.plan.md', step('Gone', 'Garden'))
    assert.equal((await fetch(`${service.registry.url}/api/dashboard/plans/${deleted.id}`, { method: 'DELETE', headers: { origin: service.registry.url } })).status, 200)

    const all = await list({ since: new Date(Date.now() - 60_000).toISOString() })
    assert.deepEqual(ids(all), [asking.id, shed.id], 'the plan that waits comes first, though the other was used later')
    const [first, second] = all.plans
    assert.equal(first.url, asking.url)
    assert.ok(first.open_questions > 0)
    assert.ok(first.steps.some((each: { asks: boolean }) => each.asks))
    assert.deepEqual(
      { ...second, last_used: '' },
      { id: shed.id, title: 'Shed', project: 'Garden', url: shed.url, open: true, last_used: '', steps_done: 1, steps_total: 1, open_questions: 0, lead: 'All steps are done', step: null, steps: [{ label: 'One', status: 'done', asks: false }] },
    )
    assert.deepEqual(all.projects.find((project: { name: string }) => project.name === 'Garden'), { name: 'Garden', color: 'gray', icon: 'folder' })
    assert.deepEqual(ids(await list({ project: 'garden' })), [shed.id])
    const one = await list({ limit: 1 })
    assert.deepEqual([ids(one), one.left_out], [[asking.id], 1])
    // Later than every use: only the plan that waits stays.
    assert.deepEqual(ids(await list({ since: new Date(Date.now() + 60_000).toISOString() })), [asking.id])
    const refused = await client.callTool({ name: 'list_plans', arguments: { since: 'yesterday' } })
    assert.equal(refused.isError, true)
    assert.match(JSON.stringify(refused.content), /since must be an ISO time/)

    // A finished plan has no page on this computer. Its steps are saved with its run.
    await client.callTool({ name: 'close_plan', arguments: { plan: join(service.home, 'shed.plan.md') } })
    const finished = (await list({ project: 'Garden' })).plans[0]
    assert.deepEqual([finished.id, finished.open, finished.url, finished.steps_done], [shed.id, false, null, 1])
  } finally {
    await client.close()
    await stopService(service)
  }
})

test('a denied consent returns access_denied and issues no code', async () => {
  const service = await startService()
  try {
    const origin = service.registry.url
    const registered = (await (await registerClient(origin)).json()) as { client_id: string }
    const authorize = new URL(`${origin}/oauth/authorize`)
    authorize.search = new URLSearchParams({
      response_type: 'code',
      client_id: registered.client_id,
      redirect_uri: REDIRECT,
      code_challenge: pkce().challenge,
      code_challenge_method: 'S256',
      state: 'abc',
    }).toString()
    const back = await answerConsent(authorize, 'deny')
    assert.equal(back.searchParams.get('error'), 'access_denied')
    assert.equal(back.searchParams.get('state'), 'abc')
    assert.equal(back.searchParams.get('iss'), origin)
    assert.equal(back.searchParams.get('code'), null)
  } finally {
    await stopService(service)
  }
})

test('only a browser on this computer can allow an agent', async () => {
  const service = await startService({ peer: '192.168.1.40' })
  try {
    const origin = service.registry.url
    const registered = (await (await registerClient(origin)).json()) as { client_id: string }
    const authorize = new URL(`${origin}/oauth/authorize`)
    authorize.search = new URLSearchParams({
      response_type: 'code',
      client_id: registered.client_id,
      redirect_uri: REDIRECT,
      code_challenge: pkce().challenge,
      code_challenge_method: 'S256',
    }).toString()
    const page = await fetch(authorize)
    assert.equal(page.status, 403)
    assert.doesNotMatch(await page.text(), /name="request"/)
    const posted = await fetch(`${origin}/oauth/authorize`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'request=anything&decision=allow',
    })
    assert.equal(posted.status, 403)
  } finally {
    await stopService(service)
  }
})

test('the token endpoint checks PKCE, uses a code once, and rotates refresh tokens', async () => {
  const service = await startService()
  try {
    const origin = service.registry.url
    const registered = (await (await registerClient(origin)).json()) as { client_id: string }
    const { verifier, challenge } = pkce()
    const authorize = new URL(`${origin}/oauth/authorize`)
    authorize.search = new URLSearchParams({
      response_type: 'code',
      client_id: registered.client_id,
      redirect_uri: REDIRECT,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    }).toString()
    const code = (await answerConsent(authorize, 'allow')).searchParams.get('code') ?? ''
    const exchange = (codeVerifier: string) =>
      fetch(`${origin}/oauth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: REDIRECT,
          client_id: registered.client_id,
          code_verifier: codeVerifier,
        }).toString(),
      })
    const wrong = await exchange(randomBytes(32).toString('base64url'))
    assert.equal(wrong.status, 400)
    assert.equal(((await wrong.json()) as { error: string }).error, 'invalid_grant')
    // The failed try used the code up.
    const late = await exchange(verifier)
    assert.equal(late.status, 400)

    const tokens = await signIn(origin)
    const refresh = (refreshToken: string) =>
      fetch(`${origin}/oauth/token`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken, client_id: tokens.clientId }).toString(),
      })
    const renewed = await refresh(tokens.refreshToken)
    assert.equal(renewed.status, 200)
    const next = (await renewed.json()) as { access_token: string; refresh_token: string }
    assert.notEqual(next.refresh_token, tokens.refreshToken)
    assert.equal((await refresh(tokens.refreshToken)).status, 400)

    const revoked = await fetch(`${origin}/oauth/revoke`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: next.access_token }).toString(),
    })
    assert.equal(revoked.status, 200)
    const refused = await fetch(`${origin}/mcp`, {
      method: 'POST',
      headers: { authorization: `Bearer ${next.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    assert.equal(refused.status, 401)
  } finally {
    await stopService(service)
  }
})

test('tokens survive a service restart', async () => {
  const service = await startService()
  const tokens = await signIn(service.registry.url)
  await stopService(service, false)
  const again = await startService({ home: service.home })
  try {
    const client = new Client({ name: 'test', version: '1.0.0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${again.registry.url}/mcp`), {
        requestInit: { headers: { authorization: `Bearer ${tokens.accessToken}` } },
      }),
    )
    assert.equal((await client.listTools()).tools.length, 9)
    await client.close()
  } finally {
    await stopService(again)
  }
})

test('registration takes only redirect URIs that cannot leak a code', async () => {
  const service = await startService()
  try {
    assert.equal((await registerClient(service.registry.url, ['http://evil.example/callback'])).status, 400)
    assert.equal((await registerClient(service.registry.url, ['javascript:alert(1)'])).status, 400)
    assert.equal((await registerClient(service.registry.url, [])).status, 400)
    assert.equal((await registerClient(service.registry.url, ['cursor://anysphere.cursor-mcp/oauth/callback'])).status, 201)
  } finally {
    await stopService(service)
  }
  assert.equal(allowedRedirectUri('https://claude.ai/api/mcp/auth_callback'), true)
  assert.equal(allowedRedirectUri('http://localhost:5000/cb'), true)
  assert.equal(allowedRedirectUri('https://example.com/cb#frag'), false)
  assert.equal(allowedRedirectUri('data:text/html,hi'), false)
  assert.equal(redirectMatches('http://127.0.0.1:1000/cb', 'http://127.0.0.1:2000/cb'), true)
  assert.equal(redirectMatches('http://127.0.0.1:1000/cb', 'http://127.0.0.1:2000/other'), false)
  assert.equal(redirectMatches('https://a.example/cb', 'https://a.example:444/cb'), false)
})

test('a 2026-07-28 client with the tasks extension gets wait_for_events back as a task, not a blocked call', async () => {
  const service = await startService()
  const url = `${service.registry.url}/mcp`
  try {
    const { accessToken } = await signIn(service.registry.url)
    const call = (method: string, params: Record<string, unknown>, options?: { tasks?: boolean }) =>
      rpc(fetch, url, accessToken, method, params, options)
    const listed = await call('server/discover', {})
    assert.deepEqual(listed.result?.capabilities?.extensions?.[TASKS_EXTENSION], {})

    // A quick tool answers as before, even for a client that takes tasks.
    const served = await call('tools/call', { name: 'serve_plan', arguments: { plan: service.plan } })
    assert.equal(served.result.resultType, 'complete')
    const page = resultJson(served.result).url as string

    // The wait comes back at once as a task, and keeps waiting in the service.
    const started = Date.now()
    const created = await call('tools/call', { name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 60 } })
    assert.ok(Date.now() - started < 2_000, 'the call did not wait for the person')
    const task = created.result
    assert.equal(task.resultType, 'task')
    assert.equal(task.status, 'working')
    assert.match(task.taskId, /^task_[a-f0-9]{48}$/)
    assert.equal(typeof task.pollIntervalMs, 'number')
    assert.ok(task.ttlMs >= 60_000)
    assert.ok(!Number.isNaN(Date.parse(task.createdAt)))
    const get = () => call('tasks/get', { taskId: task.taskId })
    assert.equal((await get()).result.status, 'working')
    const plans = (await (await fetch(`${service.registry.url}/api/plans`)).json()) as { plans: Array<{ agentConnected?: boolean }> }
    assert.equal(plans.plans[0]?.agentConnected, true, 'the page shows the agent waiting')

    // Another agent cannot read it, and a made-up id is refused the same way.
    const other = await signIn(service.registry.url)
    const stranger = await rpc(fetch, url, other.accessToken, 'tasks/get', { taskId: task.taskId })
    assert.equal(stranger.error?.code, -32602)
    assert.equal((await call('tasks/get', { taskId: 'task_nope' })).error?.code, -32602)

    // The person answers: the next poll has the batch, as a blocking call would have returned it.
    const answered = await fetch(new URL('api/interactions/fail-mode', page), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'choice', id: 'fail-mode', optionId: 'open', label: 'Fail open' }),
    })
    assert.equal(answered.status, 200)
    const done = await settleTask(get)
    assert.equal(done.status, 'completed')
    assert.equal(done.pollIntervalMs, undefined)
    const heard = resultJson(done.result)
    assert.equal(heard.events.length, 1)
    assert.equal(heard.events[0].data.optionId, 'open')
    assert.equal(heard.timedOut, false)
    // A finished task keeps its result for the next poll.
    assert.deepEqual(resultJson((await get()).result.result), heard)

    // Handed over once: a blocking wait after it hears nothing.
    const after = await call('tools/call', { name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 1 } }, { tasks: false })
    assert.equal(after.result.resultType, 'complete')
    assert.deepEqual(resultJson(after.result).events, [])

    // A cancelled task leaves what arrives queued for the next wait.
    const second = (await call('tools/call', { name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 60 } })).result
    const cancelled = await call('tasks/cancel', { taskId: second.taskId })
    assert.deepEqual(cancelled.error, undefined)
    assert.equal((await call('tasks/get', { taskId: second.taskId })).result.status, 'cancelled')
    const commented = await fetch(new URL('api/comments', page), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ partId: 'callout:redis-dependency/label', kind: 'label', text: 'Say why' }),
    })
    assert.equal(commented.status, 200)
    const queued = await call('tools/call', { name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 5 } }, { tasks: false })
    assert.equal(resultJson(queued.result).events[0].event, 'comment')

    // Nothing arrives: the task completes with an empty list at the timeout.
    const quiet = (await call('tools/call', { name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 1 } })).result
    const timedOut = await settleTask(() => call('tasks/get', { taskId: quiet.taskId }))
    assert.equal(resultJson(timedOut.result).timedOut, true)

    // Closing the plan ends a waiting task with the same error a blocking call gets.
    const closing = (await call('tools/call', { name: 'wait_for_events', arguments: { plan: service.plan, timeout_seconds: 60 } })).result
    await call('tools/call', { name: 'close_plan', arguments: { plan: service.plan } })
    const closed = await settleTask(() => call('tasks/get', { taskId: closing.taskId }))
    assert.equal(closed.result.isError, true)
    assert.match(closed.result.content[0].text, /closed while waiting/)
  } finally {
    await stopService(service)
  }
})
