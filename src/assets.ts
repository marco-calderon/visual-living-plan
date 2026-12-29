import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

type ViteManifest = Record<
  string,
  {
    file: string
    css?: string[]
    imports?: string[]
    isEntry?: boolean
    name?: string
  }
>

export type ClientAssets = {
  jsHref: string
  cssHrefs: string[]
  mermaidHref: string | null
  mermaidCssHrefs: string[]
  highlightHref: string | null
  highlightCssHrefs: string[]
  selectorHref: string | null
  selectorCssHrefs: string[]
  planMdxHref: string | null
  planMdxCssHrefs: string[]
  /** The bundle of the local service's dashboard. */
  dashboardHref: string | null
  dashboardCssHrefs: string[]
}

const here = dirname(fileURLToPath(import.meta.url))

function manifestEntry(manifest: ViteManifest, names: string[]): ViteManifest[string] | undefined {
  for (const name of names) {
    const entry = manifest[name]
    if (entry) return entry
  }
  return undefined
}

/**
 * Stylesheets an entry needs: its own and those of every chunk it imports statically. The build
 * moves CSS shared with a lazy chunk (such as the editor) into that shared chunk, so the entry's
 * own `css` list alone can miss the plan's card styles.
 */
function cssOf(manifest: ViteManifest, entry: ViteManifest[string] | undefined): string[] {
  const files: string[] = []
  const seen = new Set<string>()
  const visit = (item: ViteManifest[string] | undefined) => {
    if (!item) return
    for (const key of item.imports ?? []) {
      if (seen.has(key)) continue
      seen.add(key)
      visit(manifest[key])
    }
    files.push(...(item.css ?? []))
  }
  visit(entry)
  return [...new Set(files)].map((file) => `/client/${file}`)
}

export async function loadClientAssets(dist = clientDistDir()): Promise<ClientAssets | null> {
  const manifestPath = join(dist, '.vite/manifest.json')
  try {
    const raw = await readFile(manifestPath, 'utf8')
    const manifest = JSON.parse(raw) as ViteManifest
    const entry =
      manifestEntry(manifest, ['client/main.tsx', 'main']) ??
      Object.values(manifest).find(
        (item) =>
          item.isEntry &&
          item.name !== 'mermaid' &&
          item.name !== 'highlight' &&
          item.name !== 'selector' &&
          item.name !== 'settingsChrome' &&
          item.name !== 'planMdx' &&
          item.name !== 'dashboard',
      )

    if (!entry) return null
    const mermaid = manifestEntry(manifest, ['client/mermaid.ts', 'mermaid'])
    const highlight = manifestEntry(manifest, ['client/highlight.tsx', 'highlight'])
    const selector = manifestEntry(manifest, ['client/PlanSelector.tsx', 'selector'])
    const planMdx = manifestEntry(manifest, ['client/planMdx.tsx', 'planMdx'])
    const dashboard = manifestEntry(manifest, ['client/dashboard/main.tsx', 'dashboard'])
    return {
      jsHref: `/client/${entry.file}`,
      cssHrefs: cssOf(manifest, entry),
      mermaidHref: mermaid ? `/client/${mermaid.file}` : null,
      mermaidCssHrefs: cssOf(manifest, mermaid),
      highlightHref: highlight ? `/client/${highlight.file}` : null,
      highlightCssHrefs: cssOf(manifest, highlight),
      selectorHref: selector ? `/client/${selector.file}` : null,
      selectorCssHrefs: cssOf(manifest, selector),
      planMdxHref: planMdx ? `/client/${planMdx.file}` : null,
      planMdxCssHrefs: cssOf(manifest, planMdx),
      dashboardHref: dashboard ? `/client/${dashboard.file}` : null,
      dashboardCssHrefs: cssOf(manifest, dashboard),
    }
  } catch {
    return null
  }
}

export function clientDistDir(): string {
  return join(here, '../dist/client')
}
