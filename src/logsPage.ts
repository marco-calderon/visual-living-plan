import { renderLocalPage } from './localPage'
import type { LogLevel, ServiceLogEntry } from './serviceLog'

const css = `    .local-page .logs-filter { display: flex; flex-wrap: wrap; align-items: end; gap: 12px; }
    .local-page .logs-filter label { display: grid; gap: 4px; color: var(--muted); font-size: 14px; }
    .local-page .logs-filter select { min-height: 40px; padding: 0 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--canvas); color: var(--ink); font: 16px/1.4 var(--font-body); }
    .local-page .logs-list { margin: 0; padding: 0; list-style: none; }
    .local-page .logs-list li { padding: 10px 0; border-top: 1px solid var(--line); }
    .local-page .logs-list li:first-child { border-top: 0; padding-top: 0; }
    .local-page .logs-list p { margin: 0; overflow-wrap: anywhere; }
    .local-page .logs-facts { color: var(--muted); font-size: 14px; }
    .local-page .logs-list summary { padding: 4px 0; color: var(--muted); font-size: 14px; font-weight: 400; }
    .local-page .logs-list pre { margin: 4px 0 0; font: 13px/1.5 var(--font-mono); white-space: pre-wrap; overflow-wrap: anywhere; }`

const LEVELS: Record<LogLevel, string> = { error: 'Error', warn: 'Warning', log: 'Info' }

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)
}

function option(value: string, label: string, chosen: string): string {
  return `<option value="${escapeHtml(value)}"${value === chosen ? ' selected' : ''}>${escapeHtml(label)}</option>`
}

function row(entry: ServiceLogEntry): string {
  const at = new Date(entry.at)
  const facts = [LEVELS[entry.level], entry.source, entry.planId ? `plan ${entry.planId}` : ''].filter(Boolean).join(' · ')
  return `<li data-log-level="${entry.level}">
        <p class="logs-facts"><time datetime="${at.toISOString()}">${at.toTimeString().slice(0, 8)}</time> · ${escapeHtml(facts)}</p>
        <p>${escapeHtml(entry.message)}</p>${entry.detail ? `<details><summary>Details</summary><pre>${escapeHtml(entry.detail)}</pre></details>` : ''}
      </li>`
}

/** `/logs` on the local service: what the service and plan pages recorded on one day, newest first. */
export function renderLogsPage(view: { logs: ServiceLogEntry[]; days: string[]; day: string; level?: LogLevel; limit: number }): string {
  const levels = Object.entries(LEVELS).map(([value, label]) => option(value, label, view.level ?? ''))
  const full = view.logs.length >= view.limit ? `<p class="settings-copy">Only the newest ${view.limit} are shown.</p>` : ''
  const list = view.logs.length > 0 ? `<ol class="logs-list">${view.logs.map(row).join('')}</ol>` : '<p class="settings-copy">No logs for this day and level.</p>'
  const body = `<section class="block">
      <p class="settings-copy">Errors, warnings, and notes from the plan service and plan pages on this computer. They are kept for 30 days.</p>
      <form class="logs-filter" method="get" action="/logs">
        <label>Day<select name="day">${view.days.map((day) => option(day, day, view.day)).join('')}</select></label>
        <label>Level<select name="level">${option('', 'All', view.level ?? '')}${levels.join('')}</select></label>
        <button type="submit" class="plan-btn">Show</button>
      </form>
    </section>
    <section class="block">${full}${list}</section>`
  return renderLocalPage({ title: 'Logs', link: { href: '/agents', label: 'Agents' }, css, body })
}
