import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Write public/icons/favicon.svg: the logo on its round tile, as in src/favicon.png, with a dark
 * version for browsers in dark mode. The tile and the mark swap colors through a
 * prefers-color-scheme media query inside the SVG, so one file serves both themes.
 */
const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '../..')

export const LIGHT_TILE = '#ffffff'
export const LIGHT_MARK = '#000000'
export const DARK_TILE = '#1c1c1c'
export const DARK_MARK = '#f5f5f5'

export function faviconSvg(logo = readFileSync(join(here, 'logo.svg'), 'utf8')) {
  const mark = logo.match(/<g transform="translate\(0 18\)">[\s\S]*<\/g>(?=<\/svg>)/)?.[0]
  if (!mark) throw new Error('scripts/pwa-icons/logo.svg no longer has the expected mark group')
  const themed = mark.replace('stroke="#000"', 'class="stroke"').replace('fill="#000"', 'class="fill"')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
<style>
.tile{fill:${LIGHT_TILE}}.stroke{stroke:${LIGHT_MARK}}.fill{fill:${LIGHT_MARK}}
@media (prefers-color-scheme: dark){.tile{fill:${DARK_TILE}}.stroke{stroke:${DARK_MARK}}.fill{fill:${DARK_MARK}}}
</style>
<circle class="tile" cx="512" cy="512" r="512"/>
${themed}
</svg>
`
}

export function writeFaviconSvg() {
  const out = join(root, 'public/icons/favicon.svg')
  writeFileSync(out, faviconSvg())
  return out
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(`Wrote ${writeFaviconSvg()}`)
