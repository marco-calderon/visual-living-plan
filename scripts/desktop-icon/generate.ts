#!/usr/bin/env bun
/**
 * The desktop app icon, drawn like a macOS app icon (`bun run desktop:icons`).
 *
 * Apple's icon grid: a 1024px canvas, an 824px rounded-square body centered with 100px around it
 * for the shadow, and the continuous corner macOS uses (a superellipse). The body is a white
 * gradient, and the Cycle mark from `scripts/pwa-icons/logo.svg` sits in its middle.
 *
 * Writes `scripts/desktop-icon/icon.svg`, renders it at 1024px with Playwright's Chromium, and
 * runs `tauri icon` to produce the `.icns` and the PNGs in `src-tauri/icons/`.
 *
 * It also writes `src-tauri/icons/AppIcon.icon`, an Icon Composer bundle with a light and a dark
 * appearance. The desktop workflow compiles it into `Assets.car` with Xcode 26's actool and adds
 * that to `bundle.icon`. On macOS 26 and later the Dock and Finder show the dark icon when the
 * system's icon style is Dark. Older macOS, and local builds, use the `.icns`.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))))
const here = join(root, 'scripts/desktop-icon')
const iconsDir = join(root, 'src-tauri/icons')

const CANVAS = 1024
const BODY = 824
/** Apple's continuous corner is close to a superellipse of this exponent. */
const CORNER_EXPONENT = 5
/** Width of the mark as a share of the body. */
const MARK_SHARE = 0.56
/** The logo's 36px strokes, a little heavier so the mark holds up at 16 and 32px. */
const MARK_STROKE = 46

/** Icon Composer's canvas: the whole 1024pt square is the icon body, and macOS masks the corners. */
const COMPOSER_CANVAS = 1024
/** Light appearance: the white body and near-black mark of the `.icns`. */
const LIGHT_FILL = '#ffffff'
const LIGHT_MARK = '#171717'
/** Dark appearance: a near-black body and a near-white mark, the app's dark canvas and ink. */
const DARK_FILL = '#1c1c1c'
const DARK_MARK = '#f5f5f5'

/** The outline of the icon body, centered on the canvas. */
export function squirclePath(size = BODY, canvas = CANVAS, exponent = CORNER_EXPONENT, steps = 360): string {
  const half = size / 2
  const center = canvas / 2
  const points: string[] = []
  for (let step = 0; step < steps; step += 1) {
    const angle = (step / steps) * Math.PI * 2
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const x = center + half * Math.sign(cos) * Math.abs(cos) ** (2 / exponent)
    const y = center + half * Math.sign(sin) * Math.abs(sin) ** (2 / exponent)
    points.push(`${x.toFixed(2)} ${y.toFixed(2)}`)
  }
  return `M ${points.join(' L ')} Z`
}

/** The Cycle mark's shapes from the logo, without its own canvas offset. */
function markShapes(): string {
  const logo = readFileSync(join(root, 'scripts/pwa-icons/logo.svg'), 'utf8')
  const inner = logo.match(/<g transform="translate\(0 18\)">([\s\S]*)<\/g><\/svg>/)?.[1]
  if (!inner) throw new Error('scripts/pwa-icons/logo.svg no longer has the expected mark group')
  return inner.replaceAll('#000', '#171717').replace('stroke-width="36"', `stroke-width="${MARK_STROKE}"`)
}

/** `#rrggbb` as Icon Composer writes a color. */
export function composerColor(hex: string): string {
  const value = hex.replace('#', '')
  const channels = [0, 2, 4].map((at) => (parseInt(value.slice(at, at + 2), 16) / 255).toFixed(5))
  return `srgb:${channels.join(',')},1.00000`
}

/** The Icon Composer manifest: one layer, the mark, with a fill per appearance. */
export function composerManifest(): Record<string, unknown> {
  return {
    'fill-specializations': [
      { value: { solid: composerColor(LIGHT_FILL) } },
      { appearance: 'dark', value: { solid: composerColor(DARK_FILL) } },
    ],
    groups: [
      {
        layers: [
          {
            'image-name': 'mark.svg',
            name: 'mark',
            glass: false,
            'fill-specializations': [
              { value: { solid: composerColor(LIGHT_MARK) } },
              { appearance: 'dark', value: { solid: composerColor(DARK_MARK) } },
            ],
          },
        ],
        shadow: { kind: 'neutral', opacity: 0.5 },
        translucency: { enabled: false, value: 0.5 },
      },
    ],
    'supported-platforms': { squares: 'shared' },
  }
}

/** The mark alone on Icon Composer's canvas. Its color comes from the layer fill. */
function composerMarkSvg(markTransform: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${COMPOSER_CANVAS}" height="${COMPOSER_CANVAS}" viewBox="0 0 ${COMPOSER_CANVAS} ${COMPOSER_CANVAS}">
  <g id="mark" transform="${markTransform}">${markShapes()}</g>
</svg>
`
}

/** Write `src-tauri/icons/AppIcon.icon` with the mark centered at MARK_SHARE of the canvas. */
async function writeComposerIcon(page: import('@playwright/test').Page): Promise<void> {
  await page.setContent(`<body style="margin:0">${composerMarkSvg('')}</body>`)
  const transform = await centeredMark(page, COMPOSER_CANVAS, COMPOSER_CANVAS * MARK_SHARE)
  const bundle = join(iconsDir, 'AppIcon.icon')
  rmSync(bundle, { recursive: true, force: true })
  mkdirSync(join(bundle, 'Assets'), { recursive: true })
  writeFileSync(join(bundle, 'Assets/mark.svg'), composerMarkSvg(transform))
  writeFileSync(join(bundle, 'icon.json'), `${JSON.stringify(composerManifest(), null, 2)}\n`)
}

/** Center the `#mark` group on its drawn bounds, `width` wide, on a `canvas` square. */
function centeredMark(page: import('@playwright/test').Page, canvas: number, width: number): Promise<string> {
  return page.evaluate(
    ({ canvas, width }) => {
      const mark = document.getElementById('mark') as unknown as SVGGraphicsElement
      const box = mark.getBBox()
      const scale = width / box.width
      const x = canvas / 2 - (box.x + box.width / 2) * scale
      const y = canvas / 2 - (box.y + box.height / 2) * scale
      return `translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${scale.toFixed(4)})`
    },
    { canvas, width },
  )
}

function iconSvg(markTransform: string): string {
  const body = squirclePath()
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS}" height="${CANVAS}" viewBox="0 0 ${CANVAS} ${CANVAS}">
  <defs>
    <linearGradient id="body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#ebebeb"/>
    </linearGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#000000" flood-opacity="0.28"/>
    </filter>
  </defs>
  <path d="${body}" fill="url(#body)" filter="url(#shadow)"/>
  <path d="${body}" fill="none" stroke="#000000" stroke-opacity="0.06" stroke-width="2"/>
  <g id="mark" transform="${markTransform}">${markShapes()}</g>
</svg>
`
}

async function main(): Promise<void> {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  const work = mkdtempSync(join(tmpdir(), 'living-plan-icon-'))
  try {
    const page = await browser.newPage({ viewport: { width: CANVAS, height: CANVAS } })
    await page.setContent(`<body style="margin:0;background:transparent">${iconSvg('')}</body>`)
    // Center the mark on its drawn bounds, at MARK_SHARE of the body width.
    const transform = await centeredMark(page, CANVAS, BODY * MARK_SHARE)
    const svg = iconSvg(transform)
    writeFileSync(join(here, 'icon.svg'), svg)
    await page.setContent(`<body style="margin:0;background:transparent">${svg}</body>`)
    const png = join(work, 'icon-1024.png')
    await page.locator('svg').screenshot({ path: png, omitBackground: true })

    const tauri = spawnSync(process.execPath, ['x', 'tauri', 'icon', png, '--output', iconsDir], {
      cwd: root,
      stdio: 'inherit',
    })
    if (tauri.status !== 0) throw new Error('tauri icon failed')
    // The app ships for macOS: keep the .icns and the PNGs tauri.conf.json lists.
    for (const extra of ['android', 'ios', 'icon.ico', '64x64.png']) rmSync(join(iconsDir, extra), { recursive: true, force: true })
    for (const name of spawnSync('ls', [iconsDir], { encoding: 'utf8' }).stdout.split('\n')) {
      if (/^(Square\d+x\d+Logo|StoreLogo)\.png$/.test(name)) rmSync(join(iconsDir, name))
    }
    await writeComposerIcon(page)
    console.log('desktop:icons: wrote scripts/desktop-icon/icon.svg, src-tauri/icons/ and src-tauri/icons/AppIcon.icon')
  } finally {
    await browser.close()
    rmSync(work, { recursive: true, force: true })
  }
}

if (import.meta.main) {
  if (process.argv.includes('--icon-composer-only')) {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
    try {
      await writeComposerIcon(await browser.newPage({ viewport: { width: COMPOSER_CANVAS, height: COMPOSER_CANVAS } }))
      console.log('desktop:icons: wrote src-tauri/icons/AppIcon.icon')
    } finally {
      await browser.close()
    }
  } else {
    await main()
  }
}
