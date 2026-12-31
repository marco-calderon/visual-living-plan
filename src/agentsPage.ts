import { dashboardDocumentCss } from './dashboardParts'
import { faviconLink } from './favicon'
import { mcpAgentsHtml } from './mcpAgentsHtml'
import { webManifestHead } from './webManifest'

/**
 * `/agents` on the local service: how to connect an agent, the agents signed in, and network sharing.
 * A plan's Settings tab has the same sections, but a person needs this page before the first plan.
 */
export function renderAgentsPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  ${faviconLink}
  ${webManifestHead}
  <title>Agents · Living Plan</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
${dashboardDocumentCss()}
    .agents-page { width: min(720px, calc(100% - 2rem)); margin: 0 auto; padding: 1.5rem 0 4rem; display: grid; gap: 1rem; }
    .agents-page .block { min-width: 0; padding: 1rem; border: 1px solid var(--line); border-radius: 16px; background: var(--panel); }
    .agents-page [hidden] { display: none; }
    .agents-page h3 { margin: 0 0 0.5rem; font-size: 20px; font-weight: 600; color: var(--ink); }
    .agents-page p { line-height: 1.5; }
    .agents-page .settings-copy { margin: 0 0 0.75rem; color: var(--muted); }
    .agents-page .settings-actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 0.5rem 0 0; }
    .agents-page .desktop-only { display: none; }
    html[data-desktop] .agents-page .desktop-only { display: flex; }
    .agents-page .plan-btn { padding: 8px 14px; border: 1px solid var(--line); border-radius: 999px; background: var(--canvas); color: var(--ink); font: 600 14px/1.4 var(--font-body); text-decoration: none; cursor: pointer; }
    .agents-page .plan-btn:disabled { opacity: 0.5; cursor: default; }
    .agents-page .agents-code { margin: 0 0 0.75rem; padding: 10px 12px; border: 1px solid var(--line); border-radius: 8px; }
    .agents-page .agents-code code { font: 13px/1.5 var(--font-mono); white-space: pre-wrap; overflow-wrap: anywhere; }
    .agents-page .agents-harness { border-top: 1px solid var(--line); padding: 8px 0; }
    .agents-page .agents-harness:last-of-type { border-bottom: 1px solid var(--line); margin-bottom: 0.75rem; }
    .agents-page summary { padding: 6px 0; font-weight: 600; cursor: pointer; }
    .agents-page .agents-steps { margin: 8px 0; padding-left: 1.25rem; }
    .agents-page .agents-steps p { margin: 0 0 6px; }
  </style>
</head>
<body>
  <header class="titlebar">
    <a class="logo-btn" href="/" aria-label="Living Plan"><img class="titlebar-logo" src="/favicon.png" alt="" width="29" height="29" /></a>
    <h1 class="brand">Agents</h1>
    <div class="chrome-tools"><a class="titlebar-action" href="/dashboard">Dashboard</a></div>
  </header>
  <main class="agents-page">
    ${mcpAgentsHtml()}
  </main>
</body>
</html>`
}
