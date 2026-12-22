import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createIdleExecutionState } from '../src/execution.ts'
import { hostToolbarBarCss, hostToolbarControlsCss, hostToolbarCss } from '../src/hostToolbar.ts'
import { parsePlan } from '../src/parse.ts'
import { renderPlanPage } from '../src/render.ts'
import { defaultThemeConfig, themePayload } from '../src/theme.ts'

const plan = parsePlan(
  `---
title: POS-22 Google Ads scripts migration (AI-DLC)
summary: POS-30 in review.
agent: claude-code
---

# Scope

Keep the account structure.
`,
  'pos-22.plan.md',
)

function page(
  theme?: Parameters<typeof renderPlanPage>[0]['theme'],
  extras: Partial<Parameters<typeof renderPlanPage>[0]> = {},
): string {
  return renderPlanPage({
    plan,
    mode: 'watch',
    responses: {},
    diffs: [],
    iteration: 1,
    pendingInteractionIds: [],
    execution: createIdleExecutionState(),
    clientAssets: null,
    theme: theme ?? themePayload(defaultThemeConfig(), 'live-plan.config.json'),
    ...extras,
  })
}

function header(html: string): string {
  const barStart = html.indexOf('<header class="titlebar">')
  const barEnd = html.indexOf('</header>')
  assert.ok(barStart >= 0 && barEnd > barStart)
  return html.slice(barStart, barEnd)
}

test('the status chip opens a card; the title sits on the solid bar', () => {
  const html = page()
  const bar = header(html)
  const shell = html.indexOf('<div class="shell">')
  const logoAt = bar.indexOf('class="titlebar-logo"')
  const titleAt = bar.indexOf('<h1 class="brand" id="plan-title">')
  const chipAt = bar.indexOf('class="plan-status-chip"')
  const toolsAt = bar.indexOf('class="chrome-tools"')
  const cardAt = bar.indexOf('data-plan-card')

  assert.match(html, /--titlebar-offset:\s*3\.75rem;/)
  assert.match(html, /\.shell\s*\{[^}]*padding-top:\s*calc\(var\(--titlebar-offset\) \+ var\(--view-bar-space\) \+ var\(--space-md\)\);/)
  assert.match(html, /\.titlebar\s*\{[^}]*height:\s*var\(--titlebar-offset\);/)
  assert.match(html, /\.titlebar\s*\{[^}]*background:\s*var\(--surface\);/)
  assert.match(html, /\.titlebar\s*\{[^}]*border-bottom:\s*1px solid var\(--hairline\);/)
  assert.doesNotMatch(html, /\.titlebar\s*\{[^}]*backdrop-filter/)
  assert.match(html, /\.brand\s*\{[^}]*font-weight:\s*600;/)
  assert.match(html, /\.brand\s*\{[^}]*font-family:\s*var\(--font-display\);/)
  assert.match(html, /\.plan-card\s*\{[^}]*box-shadow:\s*var\(--shadow\);/)
  assert.doesNotMatch(html, /\.plan-card\s*\{[^}]*backdrop-filter/)
  assert.doesNotMatch(html, /\.plan-card\s*\{[^}]*0 18px 50px/)
  assert.match(html, /\.plan-card\s*\{[^}]*transform-origin:\s*top left;/)
  assert.match(html, /\.plan-card\s*\{[^}]*opacity 200ms var\(--ease-out\)/)
  assert.match(html, /\.plan-card\s*\{[^}]*transform 200ms var\(--ease-out\)/)
  assert.match(html, /\.plan-card\[data-open\]\s*\{[^}]*scale\(1\)/)
  assert.match(html, /\.plan-card\[data-closed\]\s*\{[^}]*scale\(0\.95\)/)
  assert.match(html, /--ease-out:\s*cubic-bezier\(0\.23, 1, 0\.32, 1\)/)
  assert.match(html, /setAttribute\('data-closed', ''\)/)
  assert.match(html, /addEventListener\('transitionend', planDetailsCloseListener\)/)
  assert.match(html, /propertyName !== 'opacity'/)
  assert.match(html, /setTimeout\(finishPlanDetailsClose, 280\)/)
  assert.doesNotMatch(html, /\.titlebar\s*\{[^}]*background:\s*none/)
  assert.doesNotMatch(html, /\.plan-card \.brand/)

  assert.doesNotMatch(html, /data-history-back/)
  assert.match(bar, /data-plan-details-toggle/)
  assert.match(bar, /aria-expanded="false"/)
  assert.match(bar, /aria-label="Plan details"/)
  assert.match(bar, /class="titlebar-logo" src="\/favicon.png"/)
  assert.match(bar, /data-plan-card[^>]*hidden/)
  assert.match(bar, /<h1 class="brand" id="plan-title">POS-22 Google Ads scripts migration \(AI-DLC\)<\/h1>/)
  assert.ok(logoAt >= 0 && titleAt > logoAt && chipAt > titleAt && cardAt > chipAt && toolsAt > cardAt)
  assert.doesNotMatch(bar.slice(cardAt, toolsAt), /<h1 /)
  assert.match(bar, /class="plan-status-chip"[\s\S]*?data-plan-status-label>Review</)
  assert.match(html, /\.brand\s*\{[^}]*flex:\s*0 1 auto;/)
  assert.match(html, /\.brand\s*\{[^}]*text-overflow:\s*ellipsis;/)
  assert.match(html, /@media \(max-width: 640px\)\s*\{[^}]*\.plan-status-chip \{[^}]*\}\s*\.plan-status-chip-label \{ display: none; \}/)
  assert.match(bar, /<p class="lede">POS-30 in review\.<\/p>/)
  // Plan and Workflow are in their own bar under the title bar.
  assert.doesNotMatch(bar, /data-tab-target="(?:plan|workflow)"/)
  const views = html.slice(html.indexOf('<div class="view-bar"'), html.indexOf('<div class="shell">'))
  assert.match(views, /role="tab" data-tab-target="plan" aria-selected="true">.*Plan<\/button>/)
  assert.match(views, /role="tab" data-tab-target="workflow" aria-selected="false">.*Workflow<\/button>/)
  assert.match(html, /\.view-bar\s*\{[^}]*-webkit-backdrop-filter:\s*blur/)
  assert.match(bar, /aria-label="Settings"/)
  assert.match(bar, /data-processes-toggle/)
  assert.doesNotMatch(bar, />Plan</)
  assert.doesNotMatch(bar, />Workflow</)
  assert.doesNotMatch(bar, />Settings</)
  assert.doesNotMatch(html, /class="plan-intro"/)
  assert.ok(html.indexOf('class="lede"') < shell)
  assert.ok(html.indexOf('data-plan-mode-chip') < shell)

  assert.match(bar, /data-plan-mode-chip[^>]*data-mode="watch"/)
  assert.match(bar, /data-plan-mode-value>watch</)
  assert.match(bar, /aria-label="Agent · claude-code"/)
  assert.match(bar, />claude-code</)
  assert.match(bar, /data-file-version[^>]*aria-label="Version · v1"/)
  assert.match(bar, /data-file-version-value>v1</)
  assert.doesNotMatch(bar, /Iteration ·/)
  assert.doesNotMatch(bar, /<button[^>]*data-file-version/)
  assert.match(html, /planDetailsBtn\.addEventListener\('mouseenter'/)
  assert.match(bar, /data-pending-fact[^>]*hidden/)
  assert.match(bar, /data-pending-count>0</)
  assert.match(bar, /data-pending-badge[^>]*hidden/)
  assert.match(bar, /data-workflow="idle"/)
  assert.match(bar, /data-review-chip[^>]*hidden/)
  assert.doesNotMatch(bar, />Mode |Agent <strong|Version <strong|Pending <strong|Workflow <strong/)
  assert.doesNotMatch(html, /<h2>Snapshots<\/h2>/)
  assert.doesNotMatch(html, /plan-snapshots/)

  assert.match(html, /data-layout="default"/)
  assert.doesNotMatch(html, /data-page-width="narrow"/)
  assert.match(html, /data-page-width="default"/)
  assert.match(html, /data-page-width="wide"/)
  assert.match(html, /data-page-width="full"/)
  assert.match(html, /aria-checked="true">Default</)
  assert.match(html, /Full uses the available width/)
  assert.match(html, /overflow-x:\s*clip/)
  assert.match(html, /--page-column:\s*720px/)
  assert.doesNotMatch(html, /--page-column:\s*560px/)
  assert.match(html, /--page-column:\s*1120px/)
  assert.match(html, /--page-column:\s*100%/)
  assert.match(html, /--shell-width:\s*min\(var\(--page-column\)/)
  assert.match(html, /#plan-mdx-root/)
  assert.match(html, /\.rich-table[\s\S]*?overflow-x:\s*auto/)
  // Pipe table cells wrap between words. Inline code stays on one line.
  assert.match(html, /\.rich-table :is\(th, td\) \*\s*\{[^}]*white-space:\s*normal/)
  assert.match(html, /\.rich-table :is\(th, td\) \*\s*\{[^}]*overflow-wrap:\s*normal/)
  assert.match(html, /\.rich-table :is\(th, td\) code\s*\{[^}]*white-space:\s*nowrap/)
  assert.doesNotMatch(html, /\.rich-table table\s*\{[^}]*width:\s*max-content/)
  assert.match(html, /class="layout-default"/)

  const wide = page(themePayload({ ...defaultThemeConfig(), pageWidth: 'wide' }, 'live-plan.config.json'))
  assert.match(wide, /data-layout="wide"/)
  assert.match(wide, /class="layout-wide"/)
  assert.match(wide, /data-page-width="wide"[^>]*aria-checked="true"/)

  const full = page(themePayload({ ...defaultThemeConfig(), pageWidth: 'full' }, 'live-plan.config.json'))
  assert.match(full, /data-layout="full"/)
  assert.match(full, /class="layout-full"/)
  assert.match(full, /data-page-width="full"[^>]*aria-checked="true"/)
})

test('settings can turn code wrapping on', () => {
  const off = page()
  assert.match(off, /data-wrap-code="false"/)
  assert.match(off, /id="code-wrap-label">Wrap text in code</)
  assert.match(off, /data-code-wrap[\s\S]*?aria-checked="false"/)
  assert.match(off, /theme\.wrapCode/)
  assert.match(off, /html\[data-wrap-code="true"\] \.code-block:not\(\.mermaid\):not\(\.mermaid-fallback\)/)
  assert.match(off, /:root\[data-theme="dark"\] \.plan-switch/)
  assert.match(off, /function applyWrapCode/)

  const on = page(themePayload({ ...defaultThemeConfig(), wrapCode: true }, 'live-plan.config.json'))
  assert.match(on, /data-wrap-code="true"/)
  assert.match(on, /data-code-wrap[\s\S]*?aria-checked="true"/)
  assert.match(on, /plan-switch-thumb" data-checked=""/)
})

test('pending, review, and changed sections use icons and the chip badge', () => {
  const html = page(undefined, {
    mode: 'review',
    pendingInteractionIds: ['a', 'b'],
    reviewDecision: 'approve',
    diffs: [{ index: 0, status: 'edited' }],
  })
  const bar = header(html)
  assert.match(bar, /aria-label="Plan details, 2 pending"/)
  assert.match(bar, /data-mode="review"/)
  assert.match(bar, /data-pending-count>2</)
  assert.doesNotMatch(bar, /data-pending-fact[^>]*hidden/)
  assert.doesNotMatch(bar, /data-pending-badge[^>]*hidden/)
  assert.match(bar, /data-review-chip[^>]*data-decision="approve"/)
  assert.match(bar, /data-review-value>approve</)
  assert.doesNotMatch(bar, /data-review-chip[^>]*hidden/)
  assert.match(bar, /aria-label="Changed · 1"/)
  assert.match(bar, /data-review-icon="deny"/)
  assert.match(bar, /data-review-icon="iterate"/)
})

test('the description card shows the file version and not a snapshot list', () => {
  const html = page(undefined, {
    iteration: 9,
    mdxHeadSnapshotId: 'snap_b',
    mdxSnapshots: [
      {
        id: 'snap_a',
        documentId: 'plan',
        seq: 1,
        parentId: null,
        title: 'POS-22',
        body: 'a',
        reason: 'create',
        restoredFromId: null,
        createdAt: 1,
      },
      {
        id: 'snap_b',
        documentId: 'plan',
        seq: 4,
        parentId: 'snap_a',
        title: 'POS-22',
        body: 'b',
        reason: 'edit',
        restoredFromId: null,
        createdAt: 2,
      },
    ],
  })
  const bar = header(html)
  assert.match(bar, /data-file-version[^>]*aria-label="Version · v4"/)
  assert.match(bar, /data-file-version-value>v4</)
  assert.doesNotMatch(bar, /Iteration · v9/)
  assert.doesNotMatch(bar, /<button[^>]*data-file-version/)
  assert.doesNotMatch(html, /<h2>Snapshots<\/h2>/)
  assert.doesNotMatch(html, /plan-snapshots/)
})

test('the logo links to the dashboard when the plan sits under the service', () => {
  const hosted = header(page(undefined, { basePath: '/plans/abc' }))
  assert.match(hosted, /<a class="logo-btn" href="\/dashboard" aria-label="Dashboard"/)
  assert.doesNotMatch(hosted, /class="logo-btn"[^>]*data-plan-details-toggle/)

  const remote = header(page(undefined, { dashboardHref: 'http://127.0.0.1:9477/dashboard' }))
  assert.match(remote, /<a class="logo-btn" href="http:\/\/127\.0\.0\.1:9477\/dashboard"/)

  const privatePage = header(page())
  assert.doesNotMatch(privatePage, /<a class="logo-btn"/)
  assert.match(privatePage, /<span class="logo-btn"><img class="titlebar-logo"/)
})

test('the host title bar uses the dark hairline', () => {
  assert.match(hostToolbarCss, /\.titlebar\s*\{[^}]*border-bottom:\s*1px solid var\(--hairline\);/)
  const file = readFileSync(new URL('../src/hostToolbar.css', import.meta.url), 'utf8')
  assert.match(file, /\.titlebar\s*\{[^}]*border-bottom:\s*1px solid var\(--hairline\);/)
  const styles = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  assert.match(styles, /--line:\s*var\(--hairline\)/)
  const dark = styles.split('@media (prefers-color-scheme: dark)')[1] ?? ''
  assert.match(dark, /--hairline:\s*#2c2c2c/)
  assert.doesNotMatch(dark, /--line:\s*#e4e4e7/)
})

test('a hosted plan page keeps its fixed bar, so the column starts right below it', () => {
  // The sticky bar is in the page flow. On a plan page, whose column already pads for a fixed bar,
  // it left the bar's height again as empty space above the plan.
  for (const rule of [/\.titlebar\s*\{/, /position:\s*sticky/, /\.brand\s*\{/, /\.chrome-tools\s*\{/]) {
    assert.doesNotMatch(hostToolbarControlsCss, rule)
  }
  assert.match(hostToolbarBarCss, /\.titlebar\s*\{[^}]*position:\s*sticky;/)
  assert.equal(hostToolbarCss, hostToolbarBarCss + hostToolbarControlsCss)
  assert.match(hostToolbarControlsCss, /\.titlebar-user\s*\{/)
  assert.match(hostToolbarControlsCss, /\.plan-menu-popup\s*\{/)
  assert.match(hostToolbarControlsCss, /html\[data-desktop\] \.desktop-mode\s*\{/)

  const shell = readFileSync(new URL('../src/PlanShell.tsx', import.meta.url), 'utf8')
  assert.match(shell, /<style>\{hostToolbarControlsCss\}<\/style>/)
  assert.doesNotMatch(shell, /\{hostToolbarCss\}/)
  const planCss = readFileSync(new URL('../src/planPage.css', import.meta.url), 'utf8')
  assert.match(planCss, /\.titlebar\s*\{\s*position:\s*fixed;/)
  assert.match(planCss, /\.shell\s*\{[^}]*padding-top:\s*calc\(var\(--titlebar-offset\) \+ var\(--view-bar-space\) \+ var\(--space-md\)\);/)
})

test('menu entries keep the icon and text on one centered line', () => {
  const file = readFileSync(new URL('../src/hostToolbar.css', import.meta.url), 'utf8')
  for (const css of [file, hostToolbarCss]) {
    assert.match(css, /\.plan-menu-label\s*\{[^}]*display:\s*inline-flex;[^}]*align-items:\s*center;[^}]*gap:/)
    assert.match(css, /\.plan-menu-danger[^{]*\{\s*color:\s*#dc2626;/)
    assert.match(css, /\.plan-menu-separator\s*\{/)
  }
})

test('a loopback plan explains that an account is not required', () => {
  const html = page()
  assert.match(html, /data-plan-host="local"/)
  assert.match(html, /data-host-panel="local"/)
  assert.match(html, /An account is not required/)
  assert.match(html, /__LIVE_PLAN_HOST__ = "local"/)
  assert.doesNotMatch(html, /data-host-panel="cloud"/)
})
