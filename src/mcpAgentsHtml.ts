import { mcpHarnesses } from './mcpHarnesses'

/** The MCP server's default address on this machine. The page swaps in the port it was served on. */
export const LOCAL_MCP_URL = 'http://127.0.0.1:9477/mcp'

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

/**
 * The Agents section of a local plan's Settings tab: the MCP server first, with the steps for each
 * harness, then the agents signed in to it, and network sharing (`src/localSettingsRoutes.ts`). Plain HTML: each harness is a disclosure.
 */
export function mcpAgentsHtml(url = LOCAL_MCP_URL): string {
  const harnesses = mcpHarnesses(url, 'local')
    .map((harness) => {
      const install = harness.install
        ? `<p class="settings-actions"><a class="plan-btn" href="${escapeHtml(harness.install.href)}" data-mcp-install>${escapeHtml(harness.install.label)}</a></p>`
        : ''
      const steps = harness.steps
        .map(
          (step) =>
            `<li><p>${escapeHtml(step.text)}</p>${step.code ? `<pre class="agents-code"><code data-mcp-text>${escapeHtml(step.code)}</code></pre>` : ''}</li>`,
        )
        .join('')
      return `<details class="agents-harness" data-harness="${escapeHtml(harness.id)}"><summary>${escapeHtml(harness.name)}</summary>${install}<ol class="agents-steps">${steps}</ol></details>`
    })
    .join('\n          ')
  return `<section class="block settings-section" data-section data-agents-local>
          <h3>Agents</h3>
          <p class="settings-copy">Add the MCP server of Living Plan to your agent once. It shows plans, waits for your answers, and replies to your comments with tool calls. The first time, a page opens here where you choose Allow.</p>
          <pre class="agents-code"><code data-mcp-text>${escapeHtml(url)}</code></pre>
          ${harnesses}
          <p class="settings-copy">This server shows plans from this computer. For plans on a Living Plan account, and for Claude's own connectors, add the account's server instead: its address and steps are on the account's dashboard, under Settings, then Agents.</p>
          <p class="settings-copy">The Mac app runs this server. When an agent cannot connect, open the app and choose Local.</p>
          <p class="settings-actions desktop-only"><a class="plan-btn" href="living-plan://setup/skills">Install skills</a></p>
          <script>(() => {
            // The service may run on another port. The MCP server is wherever this page came from, on loopback.
            const port = location.port || (location.protocol === 'https:' ? '443' : '80')
            const from = ${JSON.stringify(new URL(url).origin)}
            const to = 'http://127.0.0.1:' + port
            if (from === to) return
            const section = document.currentScript && document.currentScript.closest('[data-agents-local]')
            if (!section) return
            for (const node of section.querySelectorAll('[data-mcp-text]')) node.textContent = node.textContent.split(from).join(to)
            for (const link of section.querySelectorAll('[data-mcp-install]')) {
              const href = new URL(link.href)
              const config = JSON.parse(atob(href.searchParams.get('config') || ''))
              config.url = String(config.url).split(from).join(to)
              href.searchParams.set('config', btoa(JSON.stringify(config)))
              link.href = href.toString()
            }
          })()</script>
        </section>
        ${localServiceHtml()}`
}

/** Signed-in agents, network sharing, and the link to the logs. Hidden until this computer's service answers, so a phone never sees them. */
function localServiceHtml(): string {
  return `<section class="block settings-section" data-section data-local-agents hidden>
          <h3>Signed-in agents</h3>
          <p class="settings-copy" data-agents-empty>No agent is signed in yet.</p>
          <div data-agents-list></div>
          <p class="settings-copy" role="alert" data-agents-error hidden></p>
        </section>
        <section class="block settings-section" data-section data-local-lan hidden>
          <h3>Local network sharing</h3>
          <p class="settings-copy" data-lan-status role="status"></p>
          <pre class="agents-code" data-lan-link hidden><code></code></pre>
          <p class="settings-copy" data-lan-warning hidden></p>
          <p class="settings-actions"><button type="button" class="plan-btn" data-lan-toggle></button></p>
        </section>
        <section class="block settings-section" data-section data-local-logs hidden>
          <h3>Logs</h3>
          <p class="settings-copy">Errors and warnings from the plan service and plan pages. They help when something does not work.</p>
          <p class="settings-actions"><a class="plan-btn" href="/logs">Open logs</a></p>
        </section>
        <script>${LOCAL_SERVICE_SCRIPT}</script>`
}

const LOCAL_SERVICE_SCRIPT = `(() => {
            const agents = document.querySelector('[data-local-agents]')
            const lan = document.querySelector('[data-local-lan]')
            if (!agents || !lan) return
            const json = async (path, init) => {
              const response = await fetch(path, { cache: 'no-store', ...init })
              if (!response.ok) throw new Error(((await response.json().catch(() => null)) || {}).error || 'The service did not answer.')
              return response.json()
            }
            const list = agents.querySelector('[data-agents-list]')
            const problem = agents.querySelector('[data-agents-error]')
            const showAgents = async () => {
              const found = (await json('/api/settings/agents')).agents
              agents.querySelector('[data-agents-empty]').hidden = found.length > 0
              list.replaceChildren(...found.map((agent) => {
                const row = document.createElement('p')
                row.className = 'settings-actions'
                row.style.cssText = 'align-items: center; justify-content: space-between'
                const name = document.createElement('span')
                name.textContent = agent.clientName
                const button = document.createElement('button')
                button.type = 'button'
                button.className = 'plan-btn'
                button.textContent = 'Sign out'
                button.setAttribute('aria-label', 'Sign out ' + agent.clientName)
                button.addEventListener('click', async () => {
                  button.disabled = true
                  problem.hidden = true
                  try {
                    await json('/api/settings/agents/' + encodeURIComponent(agent.clientId), { method: 'DELETE' })
                  } catch (error) {
                    problem.textContent = error.message
                    problem.hidden = false
                  }
                  await showAgents().catch(() => { button.disabled = false })
                })
                row.append(name, ' ', button)
                return row
              }))
              agents.hidden = false
            }
            const status = lan.querySelector('[data-lan-status]')
            const link = lan.querySelector('[data-lan-link]')
            const warning = lan.querySelector('[data-lan-warning]')
            const toggle = lan.querySelector('[data-lan-toggle]')
            let on = false
            const showLan = (state) => {
              on = state.enabled
              status.textContent = on
                ? 'On. Devices on your network that open this link can read and answer the plans on this computer.'
                : 'Off. Only this computer can open its plans.'
              link.hidden = !state.url
              link.firstElementChild.textContent = state.url || ''
              warning.hidden = !state.warning
              warning.textContent = state.warning || ''
              toggle.textContent = on ? 'Turn off' : 'Turn on'
              toggle.hidden = !state.canChange
              toggle.disabled = false
              lan.hidden = false
              const logs = document.querySelector('[data-local-logs]')
              if (logs) logs.hidden = false
            }
            const readLan = () => json('/api/settings/lan')
            toggle.addEventListener('click', async () => {
              const wanted = !on
              toggle.disabled = true
              status.textContent = 'Restarting the service…'
              try {
                await json('/api/settings/lan', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled: wanted }) })
              } catch (error) {
                status.textContent = error.message
                toggle.disabled = false
                return
              }
              // The service stops and starts again. Wait until the new one answers with the new state.
              for (let tries = 0; tries < 40; tries += 1) {
                await new Promise((done) => setTimeout(done, 500))
                const state = await readLan().catch(() => null)
                if (state && state.enabled === wanted && (!wanted || state.url || state.warning)) { showLan(state); return }
              }
              status.textContent = 'The service did not start again. Open the Living Plan app.'
              toggle.disabled = false
            })
            showAgents().catch(() => {})
            readLan().then(showLan).catch(() => {})
          })()`
