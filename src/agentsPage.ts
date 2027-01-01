import { renderLocalPage } from './localPage'
import { mcpAgentsHtml } from './mcpAgentsHtml'

const css = `    .local-page .agents-code { margin: 0 0 0.75rem; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; }
    .local-page .agents-code code { font: 13px/1.5 var(--font-mono); white-space: pre-wrap; overflow-wrap: anywhere; }
    .local-page .agents-harness { border-top: 1px solid var(--line); padding: 8px 0; }
    .local-page .agents-harness:last-of-type { border-bottom: 1px solid var(--line); margin-bottom: 0.75rem; }
    .local-page summary { padding: 6px 0; font-weight: 600; cursor: pointer; }
    .local-page .agents-steps { margin: 8px 0; padding-left: 1.25rem; }
    .local-page .agents-steps p { margin: 0 0 6px; }`

/**
 * `/agents` on the local service: how to connect an agent, the agents signed in, and network sharing.
 * A plan's Settings tab has the same sections, but a person needs this page before the first plan.
 */
export function renderAgentsPage(): string {
  return renderLocalPage({ title: 'Agents', link: { href: '/dashboard', label: 'Dashboard' }, css, body: mcpAgentsHtml() })
}
