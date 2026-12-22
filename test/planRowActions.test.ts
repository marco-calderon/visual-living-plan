import assert from 'node:assert/strict'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { readFile } from 'node:fs/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'
import { PlanVersionsMenu } from '../client/chrome/PlanVersionsMenu.tsx'
import { PlanRowActions } from '../src/routes/PlanRowActions.tsx'

function html(props: Parameters<typeof PlanRowActions>[0]): string {
  return renderToStaticMarkup(createElement(PlanRowActions, props))
}

function control(source: string, label: string): string {
  const marker = `aria-label="${label}"`
  const at = source.indexOf(marker)
  assert.ok(at >= 0, label)
  const start = source.lastIndexOf('<', at)
  const tag = source.slice(start + 1, source.indexOf(' ', start))
  const end = source.indexOf(`</${tag}>`, at)
  assert.ok(end > at, label)
  return source.slice(start, end + tag.length + 3)
}

test('a row shows one More actions button and no Open button', () => {
  const source = html({
    planId: 'abc',
    title: 'Rate limiting rollout',
    showVersions: true,
    onDelete: async () => true,
  })

  const more = control(source, 'More actions')
  assert.match(more, /plan-btn-ghost/)
  assert.match(more, /aria-haspopup="menu"/)
  assert.match(more, /lucide-ellipsis|lucide-more-horizontal/)

  // The title opens the plan. Versions and Delete live in the menu.
  assert.doesNotMatch(source, /aria-label="Open"/)
  assert.doesNotMatch(source, /aria-label="Versions"/)
  assert.equal(source.match(/class="[^"]*\bplan-action\b[^"]*"/g)?.length, 1)
})

test('neither dashboard offers the plan file in a row menu', async () => {
  for (const path of ['../src/routes/PlanRowActions.tsx', '../src/dashboardClientScript.ts']) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /Plan file|\/archive\//, path)
  }
})

test('a row with no actions renders nothing', () => {
  assert.equal(html({}), '')
})

test('the versions menu trigger is an icon button with a chevron', () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const source = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client },
      createElement(PlanVersionsMenu, {
        planId: 'abc',
        label: 'Versions',
        triggerClassName: '',
        iconOnly: true,
      }),
    ),
  )
  const versions = control(source, 'Versions')
  assert.match(versions, /plan-btn-ghost/)
  assert.match(versions, /plan-action-menu/)
  assert.match(versions, /lucide-chevron-down/)
  assert.doesNotMatch(versions, />\s*Versions\s*</)
  assert.match(versions, /data-slot="tooltip-trigger"/)
})
