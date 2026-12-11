import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { composerColor, composerManifest } from '../scripts/desktop-icon/generate.ts'

const root = resolve(import.meta.dir, '..')
const bundle = join(root, 'src-tauri/icons/AppIcon.icon')

test('the desktop build compiles the Icon Composer icon and adds it to bundle.icon', () => {
  const workflow = readFileSync(join(root, '.github/workflows/desktop.yml'), 'utf8')
  assert.match(workflow, /xcrun actool src-tauri\/icons\/AppIcon\.icon /)
  assert.match(workflow, /--app-icon AppIcon /)
  assert.match(workflow, /\.bundle\.icon \+ \[\$car\]/)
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
