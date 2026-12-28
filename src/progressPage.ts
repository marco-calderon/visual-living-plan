import type { ClientAssets } from './assets'
import { clientLogScript } from './clientLog'
import { dashboardDocumentCss } from './dashboardParts'
import { faviconLink } from './favicon'
import { webManifestHead } from './webManifest'

/** The local service's Progress page. client/progress/main.tsx draws it, with the hosted page's components. */
export function renderProgressPage(assets?: Pick<ClientAssets, 'progressHref' | 'progressCssHrefs'>): string {
  const styles = (assets?.progressCssHrefs ?? []).map((href) => `<link rel="stylesheet" href="${href}" />`).join('\n  ')
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  ${faviconLink}
  ${webManifestHead}
  <title>Plan progress · Living Plan</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
${dashboardDocumentCss()}
  </style>
  ${styles}
</head>
<body>
  <div id="progress-root">${assets?.progressHref ? '' : '<p>The client build is missing. Run <code>bun run build:client</code>.</p>'}</div>
  <script>${clientLogScript('/api/logs')}</script>
  ${assets?.progressHref ? `<script type="module" src="${assets.progressHref}"></script>` : ''}
</body>
</html>`
}
