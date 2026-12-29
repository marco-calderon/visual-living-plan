import type { ClientAssets } from './assets'
import { clientLogScript } from './clientLog'
import { dashboardDocumentCss } from './dashboardParts'
import { faviconLink } from './favicon'
import { webManifestHead } from './webManifest'

/** The local service's dashboard. client/dashboard/main.tsx draws it, with the page the hosted app shows. */
export function renderDashboardPage(assets?: Pick<ClientAssets, 'dashboardHref' | 'dashboardCssHrefs'>): string {
  const styles = (assets?.dashboardCssHrefs ?? []).map((href) => `<link rel="stylesheet" href="${href}" />`).join('\n  ')
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  ${faviconLink}
  ${webManifestHead}
  <title>Plan dashboard · Living Plan</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
${dashboardDocumentCss()}
  </style>
  ${styles}
</head>
<body>
  <div id="dashboard-root">${assets?.dashboardHref ? '' : '<p>The client build is missing. Run <code>bun run build:client</code>.</p>'}</div>
  <script>${clientLogScript('/api/logs')}</script>
  ${assets?.dashboardHref ? `<script type="module" src="${assets.dashboardHref}"></script>` : ''}
</body>
</html>`
}
