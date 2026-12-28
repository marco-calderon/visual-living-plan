import { dashboardLoadingCss, rowSkeletonHtml } from './dashboardLoading'
import { DASHBOARD_FILTERS, DASHBOARD_TABS } from './dashboardFormat'
import { DASHBOARD_ICONS, dashboardRowsCss } from './dashboardRows'
import { dashboardSearchCss } from './dashboardSearchView'
import { hostToolbarCss } from './hostToolbar'
import { PROJECT_NAME_LIMIT } from './planProject'

/** Dashboard document CSS, shared by the loopback page and the Start route. */
export function dashboardDocumentCss(): string {
  return `    :root {
      color-scheme: light;
      --ink: #181e25;
      --charcoal: #34393f;
      --muted: #666666;
      --canvas: #ffffff;
      --surface: #f5f5f5;
      --paper: var(--canvas);
      --panel: var(--surface);
      --hairline: #e9e9e9;
      --hairline-strong: #d4d4d8;
      --hairline-strong-hover: #a1a1aa;
      --line: var(--hairline);
      --accent: #0094fc;
      --primary: #171717;
      --primary-hover: #242424;
      --on-primary: #ffffff;
      --accent-soft: #dbeafe;
      --good: #0a7a38;
      --good-soft: #dcf5e2;
      --warn: #9a3412;
      --warn-soft: #ffedd5;
      --danger: #c9372c;
      --shadow: none;
      --shadow-popover: 0 4px 6px rgba(0, 0, 0, 0.08);
      --font-body: "DM Sans", Inter, "Helvetica Neue", Helvetica, Arial, sans-serif;
      --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      --space-xxs: 4px;
      --space-xs: 8px;
      --space-sm: 12px;
      --space-md: 16px;
      --space-lg: 20px;
      --space-xl: 24px;
      --space-xxl: 32px;
      --space-section: 64px;
      --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
      --ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        color-scheme: dark;
        --ink: #ededed;
        --charcoal: #ededed;
        --muted: #949494;
        --canvas: #171717;
        --surface: #1c1c1c;
        --paper: var(--canvas);
        --panel: var(--surface);
        --hairline: #2c2c2c;
        --hairline-strong: #4a4a4a;
        --hairline-strong-hover: #666666;
        --line: var(--hairline);
        --accent: #0094fc;
        --primary: #ffffff;
        --primary-hover: #f5f5f5;
        --on-primary: #171717;
        --accent-soft: rgba(147, 197, 253, 0.14);
        --good: #6edb8f;
        --good-soft: rgba(134, 239, 172, 0.12);
        --warn: #fdba74;
        --warn-soft: rgba(253, 186, 116, 0.12);
        --danger: #ffc9bd;
        --shadow: none;
        --shadow-popover: 0 4px 6px rgba(0, 0, 0, 0.08);
      }
    }
    html, body { overflow-x: clip; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: var(--charcoal);
      font-family: var(--font-body);
      background: var(--canvas);
    }
    ${hostToolbarCss}
    ${dashboardSearchCss()}
    ${dashboardLoadingCss()}
    ${dashboardRowsCss()}
    [hidden] { display: none !important; }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes row-in {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      :is(.dash-row, .dash-group).enter { animation: row-in 150ms var(--ease-out) backwards; }
    }
    .plan-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-xs);
      height: 36px;
      border: 1px solid var(--hairline);
      background: var(--canvas);
      color: var(--ink);
      border-radius: 999px;
      padding: 0 var(--space-md);
      font: inherit;
      font-size: 14px;
      font-weight: 500;
      line-height: 1;
      cursor: pointer;
      text-decoration: none;
      transition: transform 160ms var(--ease-out), background-color 150ms ease, border-color 150ms ease;
    }
    .plan-btn svg { width: 16px; height: 16px; flex: none; }
    .plan-btn-ghost {
      border-color: transparent;
      background: transparent;
      color: var(--ink);
    }
    .plan-btn-ghost:hover {
      background: color-mix(in srgb, var(--ink) 6%, transparent);
      border-color: transparent;
    }
    .plan-btn:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .plan-btn:active { transform: scale(0.97); }
    @media (prefers-reduced-motion: reduce) {
      .plan-btn { transition: background-color 150ms ease, border-color 150ms ease; }
      .plan-btn:active { transform: none; }
    }
    .plan-btn-primary { border-color: var(--primary); background: var(--primary); color: var(--on-primary); }
    .plan-btn-primary:hover { border-color: var(--primary-hover); background: var(--primary-hover); }
    .plan-btn-secondary { border-color: var(--hairline-strong); }
    .plan-btn-secondary:hover:not(:disabled) { border-color: var(--hairline-strong-hover); }
    .plan-btn-destructive { background: #dc2626; border-color: #dc2626; color: #ffffff; }
    .plan-btn-destructive:hover:not(:disabled) { background: #b91c1c; border-color: #b91c1c; }
    .plan-btn:disabled { opacity: 0.6; cursor: progress; }
    /* The class alone, so the drawer of dialog.dash-sheet wins on a phone. */
    .plan-alert-content {
      width: min(28rem, calc(100vw - 32px));
      margin: auto;
      padding: 24px;
      border: 1px solid var(--line);
      border-radius: 16px;
      background: var(--canvas);
      color: var(--ink);
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.18);
    }
    dialog.plan-alert-content[open] { display: grid; gap: 16px; }
    dialog.plan-alert-content::backdrop { background: rgba(0, 0, 0, 0.45); }
    .plan-alert-header { display: grid; gap: 8px; }
    .plan-alert-title { margin: 0; font-size: 18px; font-weight: 600; line-height: 1.4; }
    .plan-alert-description { margin: 0; color: var(--muted); font-size: 14px; line-height: 1.5; }
    .plan-alert-error { margin: 0; color: #dc2626; font-size: 14px; }
    .plan-alert-footer { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }`
}

/** Lucide "search", the field's leading icon. A spinner takes its place while a search runs. */
const searchGlassSvg =
  '<svg class="dash-search-glass" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path></svg>'

const PERIODS: Array<[id: string, label: string, aria: string]> = [
  ['day', 'Today', ''],
  ['week', 'Week', 'This week'],
  ['month', 'Month', 'This month'],
]

/** Activity numbers and Refresh, for the title bar. */
export function dashboardToolsHtml(lede: string): string {
  const periods = PERIODS.map(
    ([id, label, aria]) =>
      `<button type="button" class="dash-tab" data-period="${id}" aria-pressed="${id === 'day'}"${aria ? ` aria-label="${aria}"` : ''}>${label}</button>`,
  ).join('')
  return `<div class="dash-tools">
        <button type="button" class="dash-icon-btn" popovertarget="dash-activity" aria-label="Activity numbers" title="Activity numbers">${DASHBOARD_ICONS.activity}</button>
        <div class="dash-pop" id="dash-activity" popover="auto" role="group" aria-label="Activity numbers">
          <div class="tabs" role="group" aria-label="Period">${periods}</div>
          <p class="status" id="status" aria-live="polite">Loading plans…</p>
          <div class="dash-numbers" id="stats"></div>
          <p class="lede dash-footnote">${lede}</p>
        </div>
        <a class="dash-icon-btn" href="/progress" aria-label="Progress of all plans" title="Progress of all plans">${DASHBOARD_ICONS.progress}</a>
        <button type="button" class="dash-icon-btn" id="refresh" aria-label="Refresh" title="Refresh">${DASHBOARD_ICONS.refresh}</button>
      </div>`
}

/** The tabs, search, and plan list, without the document shell. */
export function dashboardMainHtml(): string {
  const tabs = DASHBOARD_TABS.map(
    (tab) => `<button type="button" class="dash-tab" data-filter="${tab.id}" aria-pressed="${tab.id === 'all'}">${tab.label} <span></span></button>`,
  ).join('')
  const statuses = DASHBOARD_FILTERS.map(
    (item) =>
      `<label class="dash-option"><input type="radio" name="dash-status" value="${item.id}"${item.id === 'all' ? ' checked' : ''} />${item.label}</label>`,
  ).join('')
  return `  <main class="dashboard">
    <div class="dash-bar">
      <div class="dash-tabs" role="group" aria-label="Show plans">${tabs}</div>
      <form class="dash-search" id="search-form" role="search" aria-label="Search plans">
        <span class="dash-search-box" id="search-box">
          <span class="dash-search-icon" aria-hidden="true">${searchGlassSvg}<span class="dash-spinner"></span></span>
          <input class="dash-search-field" id="search-query" type="search" name="q" maxlength="200" placeholder="Search plans" aria-label="Search plans" autocomplete="off" />
        </span>
        <span class="dash-search-actions" id="search-actions" hidden>
          <button type="button" class="plan-btn plan-btn-ghost" id="search-clear">Clear</button>
        </span>
        <button type="button" class="dash-icon-btn" id="options" popovertarget="dash-options" aria-label="Filter and search options" title="Filter and search options">${DASHBOARD_ICONS.options}</button>
        <div class="dash-pop dash-pop-options" id="dash-options" popover="auto" role="group" aria-label="Filter and search options">
          <fieldset><legend>Status</legend>${statuses}</fieldset>
          <fieldset><legend>View</legend>
            <label class="dash-option"><input type="checkbox" id="group-projects" checked />Group by project</label>
            <button type="button" class="dash-menu-item" id="manage-projects">${DASHBOARD_ICONS.folder}Manage projects</button>
            <button type="button" class="dash-menu-item" id="select-plans" disabled>${DASHBOARD_ICONS.select}Select plans</button>
          </fieldset>
          <fieldset><legend>Search</legend>
            <label class="dash-option"><input type="checkbox" id="search-versions" />Include saved versions</label>
            <label class="dash-option"><input type="checkbox" id="search-any" />Match any term</label>
          </fieldset>
        </div>
      </form>
    </div>
    <div id="search-view" hidden>
      <div class="dash-search-note-row">
        <p class="dash-search-note" id="search-status" aria-live="polite"></p>
        <button type="button" class="plan-btn plan-btn-secondary" id="search-retry" hidden>Try again</button>
      </div>
      <div class="dash-search-results" id="search-results"></div>
    </div>
    <section class="dash-list" id="plans" aria-label="Plans" aria-busy="true">
      <p class="dash-notice" id="notice" role="status" hidden>Could not refresh. These plans may be out of date.</p>
      <div class="dash-list-head" id="list-head" aria-hidden="true" hidden><span></span><span>Plan</span><span>Waiting on you</span><span>Progress</span><span>Last used</span><span></span></div>
      <ul class="dash-rows" id="rows">${rowSkeletonHtml()}</ul>
      <div class="dash-empty" id="empty" hidden></div>
      <button type="button" class="plan-btn plan-btn-secondary dash-more" id="more" hidden></button>
    </section>
    <div class="dash-selection" id="selection" role="group" aria-label="Selected plans" hidden>
      <p id="selection-count" role="status"></p>
      <button type="button" class="plan-btn plan-btn-secondary" id="selection-cancel">Cancel</button>
      <button type="button" class="plan-btn plan-btn-primary" id="selection-move">Move to project</button>
    </div>
    <p class="dash-toast" id="toast" role="status"></p>
    <dialog id="projects-dialog" class="dash-move dash-sheet" aria-labelledby="projects-dialog-title"></dialog>
    <div class="dash-pop dash-pop-menu" id="project-menu" popover="auto" role="menu" aria-label="Project">
      <button type="button" class="dash-menu-item" role="menuitem" data-view="edit">Rename project</button>
      <button type="button" class="dash-menu-item" role="menuitem" data-view="remove">Remove project</button>
    </div>
    <dialog id="move-dialog" class="dash-move dash-sheet" aria-labelledby="move-dialog-title">
      <h2 id="move-dialog-title">Move to project</h2>
      <p class="dash-move-plan" id="move-dialog-plan"></p>
      <div class="dash-move-list" id="move-dialog-list" role="group" aria-label="Projects"></div>
      <form id="move-dialog-form">
        <label for="move-dialog-name">New project</label>
        <input id="move-dialog-name" type="text" maxlength="${PROJECT_NAME_LIMIT}" autocomplete="off" />
        <p class="dash-move-error" id="move-dialog-error" role="alert" hidden>Could not move the plan. Try again.</p>
        <div class="dash-move-actions">
          <button type="button" class="plan-btn plan-btn-secondary" id="move-dialog-cancel">Cancel</button>
          <button type="submit" class="plan-btn plan-btn-primary">Move</button>
        </div>
      </form>
    </dialog>
    <dialog id="delete-dialog" class="plan-alert-content dash-sheet" role="alertdialog" aria-labelledby="delete-dialog-title" aria-describedby="delete-dialog-text">
      <div class="plan-alert-header">
        <h2 class="plan-alert-title" id="delete-dialog-title">Delete this plan?</h2>
        <p class="plan-alert-description" id="delete-dialog-text">“<span id="delete-dialog-name"></span>” will be removed from the dashboard. Its file and history stay stored, and serving the plan again brings it back.</p>
      </div>
      <p class="plan-alert-error" id="delete-dialog-error" role="alert" hidden>Could not delete the plan. Try again.</p>
      <div class="plan-alert-footer">
        <button type="button" class="plan-btn plan-btn-secondary" id="delete-dialog-cancel">Cancel</button>
        <button type="button" class="plan-btn plan-btn-destructive" id="delete-dialog-confirm">Delete</button>
      </div>
    </dialog>
  </main>`
}
