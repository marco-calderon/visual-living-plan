import { dashboardDocumentCss } from './dashboardParts'
import { faviconLink } from './favicon'
import { webManifestHead } from './webManifest'

/** A page of the local service beside the dashboard: `/agents` and `/logs`. `title` and `body` are HTML. */
export function renderLocalPage(page: { title: string; link: { href: string; label: string }; css: string; body: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  ${faviconLink}
  ${webManifestHead}
  <title>${page.title} · Living Plan</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
${dashboardDocumentCss()}
    .local-page { width: min(720px, calc(100% - 2rem)); margin: 0 auto; padding: 1.5rem 0 4rem; display: grid; gap: 1rem; }
    .local-page .block { min-width: 0; padding: 1rem; border: 1px solid var(--line); border-radius: 16px; background: var(--panel); }
    .local-page [hidden] { display: none; }
    .local-page h3 { margin: 0 0 0.5rem; font-size: 20px; font-weight: 600; color: var(--ink); }
    .local-page p { line-height: 1.5; }
    .local-page .settings-copy { margin: 0 0 0.75rem; color: var(--muted); }
    .local-page .settings-actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 0.5rem 0 0; }
    .local-page .desktop-only { display: none; }
    html[data-desktop] .local-page .desktop-only { display: flex; }
    .local-page .plan-btn { padding: 8px 14px; border: 1px solid var(--line); border-radius: 999px; background: var(--canvas); color: var(--ink); font: 600 14px/1.4 var(--font-body); text-decoration: none; cursor: pointer; }
    .local-page .plan-btn:disabled { opacity: 0.5; cursor: default; }
${page.css}
  </style>
</head>
<body>
  <header class="titlebar">
    <a class="logo-btn" href="/" aria-label="Living Plan"><img class="titlebar-logo" src="/favicon.png" alt="" width="29" height="29" /></a>
    <h1 class="brand">${page.title}</h1>
    <div class="chrome-tools"><a class="titlebar-action" href="${page.link.href}">${page.link.label}</a></div>
  </header>
  <main class="local-page">
    ${page.body}
  </main>
</body>
</html>`
}
