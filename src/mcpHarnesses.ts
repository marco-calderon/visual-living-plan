/**
 * How to add the Living Plan MCP server to common agent harnesses. The hosted settings dialog and
 * the local plan page's Settings tab both render this list, so the two stay the same.
 */

export type HarnessStep = {
  text: string
  /** A command or config to copy. */
  code?: string
}

export type McpHarness = {
  id: string
  name: string
  steps: HarnessStep[]
  /** A one-click install link, where the harness has one. */
  install?: { href: string; label: string }
}

/** The server name each harness lists it under. */
export const MCP_SERVER_NAME = 'living-plan'

function base64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

/** Cursor's install link carries the mcp.json entry, base64 encoded. */
export function cursorInstallLink(url: string): string {
  const config = base64(JSON.stringify({ url }))
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=${MCP_SERVER_NAME}&config=${encodeURIComponent(config)}`
}

/**
 * The harnesses, in the order shown. `host` is where the server runs: Claude's own connectors call
 * from Anthropic's servers, so they reach the hosted server only, never one on this computer.
 */
export function mcpHarnesses(url: string, host: 'local' | 'cloud'): McpHarness[] {
  const signIn =
    host === 'cloud'
      ? 'A Living Plan page opens. Sign in if asked, then choose Allow.'
      : 'A Living Plan page opens in the browser on this computer. Choose Allow.'
  const harnesses: McpHarness[] = [
    {
      id: 'claude',
      name: 'Claude',
      steps: [
        { text: 'In Claude on the web, desktop, or mobile, open Settings, then Connectors, and choose Add custom connector.' },
        { text: 'Name it Living Plan and paste the server URL.', code: url },
        { text: `Choose Connect. ${signIn}` },
      ],
    },
    {
      id: 'claude-code',
      name: 'Claude Code',
      steps: [
        { text: 'Add the server once for every project:', code: `claude mcp add --transport http --scope user ${MCP_SERVER_NAME} ${url}` },
        { text: `In Claude Code, run /mcp, pick ${MCP_SERVER_NAME}, and choose Authenticate. ${signIn}` },
      ],
    },
    {
      id: 'codex',
      name: 'Codex',
      steps: [
        { text: 'Add the server:', code: `codex mcp add ${MCP_SERVER_NAME} --url ${url}` },
        { text: `Sign in. ${signIn}`, code: `codex mcp login ${MCP_SERVER_NAME}` },
      ],
    },
    {
      id: 'cursor',
      name: 'Cursor',
      install: { href: cursorInstallLink(url), label: 'Add to Cursor' },
      steps: [
        { text: 'Use the button, or add this to ~/.cursor/mcp.json:', code: JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { url } } }, null, 2) },
        { text: `In Cursor Settings, under MCP, choose Connect next to ${MCP_SERVER_NAME}. ${signIn}` },
      ],
    },
    {
      id: 'vscode',
      name: 'VS Code',
      steps: [
        { text: 'Add the server to your user profile:', code: `code --add-mcp '${JSON.stringify({ name: MCP_SERVER_NAME, type: 'http', url })}'` },
        { text: `Start the server from the Extensions view or the MCP: List Servers command. ${signIn}` },
      ],
    },
    {
      id: 'gemini',
      name: 'Gemini CLI',
      steps: [
        { text: 'Add the server:', code: `gemini mcp add --transport http --scope user ${MCP_SERVER_NAME} ${url}` },
        { text: `In Gemini CLI, sign in. ${signIn}`, code: `/mcp auth ${MCP_SERVER_NAME}` },
      ],
    },
    {
      id: 'windsurf',
      name: 'Windsurf',
      steps: [
        { text: 'Add this to ~/.codeium/windsurf/mcp_config.json:', code: JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { serverUrl: url } } }, null, 2) },
        { text: `Refresh the MCP servers in Cascade. ${signIn}` },
      ],
    },
    {
      id: 'other',
      name: 'Other',
      steps: [
        { text: 'Add it as a streamable HTTP server with this URL. The agent signs in with OAuth and registers itself; there is no key to paste.', code: url },
        { text: signIn },
      ],
    },
  ]
  return host === 'cloud' ? harnesses : harnesses.filter((harness) => harness.id !== 'claude')
}
