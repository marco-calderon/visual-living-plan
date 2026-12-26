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

test('an open row offers Open plan and Versions first and Delete last, as named icons', () => {
  const source = html({
    openUrl: 'https://plans.example/plans/abc/',
    planId: 'abc',
    title: 'Rate limiting rollout',
    showVersions: true,
    onDelete: async () => true,
  })
  assert.match(control(source, 'Open plan'), /^<a class="plan-btn plan-btn-primary" href="https:\/\/plans\.example\/plans\/abc\/"/)
  const labels = ['Open plan', 'Versions', 'Delete']
  for (const label of labels) {
    const button = control(source, label)
    assert.match(button, /<svg/, label)
    assert.equal(button.replace(/<[^>]*>/g, ''), '', label)
  }
  const order = labels.map((label) => source.indexOf(`aria-label="${label}"`))
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? -1)), order.join())
  assert.doesNotMatch(source, /More actions/)
  // The confirmation shows only after a press.
  assert.doesNotMatch(source, /Delete this plan\?/)
})

test('a finished plan has no Open plan, and Delete waits for a connection', () => {
  const source = html({ planId: 'abc', offline: true, onDelete: async () => true })
  assert.doesNotMatch(source, /Open plan/)
  assert.match(source, /class="dash-delete"[^>]* disabled=""/)
})

test('neither dashboard links the plan file from a row', async () => {
  for (const path of ['../src/routes/PlanRowActions.tsx', '../src/dashboardClientScript.ts']) {
    const source = await readFile(new URL(path, import.meta.url), 'utf8')
    assert.doesNotMatch(source, /\/archive\//, path)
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
