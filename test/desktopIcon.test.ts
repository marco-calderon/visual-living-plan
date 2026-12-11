import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { composerColor, composerManifest } from '../scripts/desktop-icon/generate.ts'

const root = resolve(import.meta.dir, '..')
const bundle = join(root, 'src-tauri/icons/AppIcon.icon')

test('tauri.conf.json bundles the Icon Composer icon after the .icns fallback', () => {
  const config = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'))
  const icons: string[] = config.bundle.icon
  assert.ok(icons.includes('icons/AppIcon.icon'))
  assert.ok(icons.indexOf('icons/icon.icns') < icons.indexOf('icons/AppIcon.icon'))
})

test('the committed AppIcon.icon matches the generator and has a dark appearance', () => {
  const manifest = JSON.parse(readFileSync(join(bundle, 'icon.json'), 'utf8'))
  assert.deepEqual(manifest, composerManifest())
  const appearances = (manifest['fill-specializations'] as { appearance?: string }[]).map((spec) => spec.appearance)
  assert.deepEqual(appearances, [undefined, 'dark'])
  const layer = manifest.groups[0].layers[0]
  assert.ok(existsSync(join(bundle, 'Assets', layer['image-name'])))
  assert.deepEqual(
    layer['fill-specializations'].map((spec: { appearance?: string }) => spec.appearance),
    [undefined, 'dark'],
  )
})

test('composerColor writes sRGB components as Icon Composer does', () => {
  assert.equal(composerColor('#ffffff'), 'srgb:1.00000,1.00000,1.00000,1.00000')
  assert.equal(composerColor('#171717'), 'srgb:0.09020,0.09020,0.09020,1.00000')
})
