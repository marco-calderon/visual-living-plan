import { mcpHarnesses } from './mcpHarnesses'

/** The MCP server's default address on this machine. The page swaps in the port it was served on. */
export const LOCAL_MCP_URL = 'http://127.0.0.1:9477/mcp'

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

/**
 * The Agents section of a local plan's Settings tab: the MCP server first, with the steps for each
 * harness, then the command line. Plain HTML: each harness is a disclosure, no script needed.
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
          <p class="settings-copy"><strong>MCP server (recommended).</strong> Add Living Plan to your agent once. It shows plans, waits for your answers, and replies to your comments with tool calls, with no shell commands to keep running. The first time, a page opens here where you choose Allow.</p>
          <pre class="agents-code"><code data-mcp-text>${escapeHtml(url)}</code></pre>
          ${harnesses}
          <p class="settings-copy">This server shows plans from this computer. For plans on a Living Plan account, and for Claude's own connectors, add the account's server instead: its address and steps are on the account's dashboard, under Settings, then Agents. <code>live-plan mcp</code> prints both once the terminal is signed in.</p>
          <p class="settings-copy"><code>live-plan mcp</code> prints the address and the agents signed in. <code>live-plan mcp revoke</code> signs them out. The service has to be running: any <code>live-plan</code> command or the desktop app starts it.</p>
          <p class="settings-copy"><strong>Command line.</strong> For an agent without MCP, <code>live-plan serve</code>, <code>events</code>, <code>reply</code>, and <code>mode</code> do the same from a terminal. The live-plan skill teaches both ways: <code>live-plan skills install</code> copies it into Claude Code, Codex, Cursor, Gemini CLI, and OpenCode.</p>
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
        </section>`
}
