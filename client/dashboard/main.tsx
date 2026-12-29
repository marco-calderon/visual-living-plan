import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { DashboardPeriod } from '../../src/dashboard.ts'
import { DesktopModeSwitch } from '../../src/DesktopModeSwitch.tsx'
import type { PlanCopy } from '../../src/planSync.ts'
import { hideBarsOnScroll } from '../../src/hideBars.ts'
import { registerServiceWorker } from '../../src/registerServiceWorker.ts'
import { QueryProvider } from '../queryClient.tsx'
import { DashboardPage, type DashboardSource } from './DashboardPage.tsx'

const SOURCE: DashboardSource = {
  api: '/api/dashboard',
  local: true,
  lede:
    "Running plans and plans that have already executed. Summaries follow the local day, week, and month. Files modified is the largest git change set seen during the run. Each plan file is kept in the registry's plans folder.",
  deleteText: 'will be removed from the dashboard. Its file and history stay stored, and serving the plan again brings it back.',
  async read() {
    const response = await fetch('/api/progress', { cache: 'no-store' })
    if (!response.ok) throw new Error('Could not read the plans.')
    const answer = (await response.json()) as Pick<PlanCopy, 'plans' | 'measuring' | 'created' | 'projects' | 'summaries'>
    const now = Date.now()
    return { copy: { ...answer, account: 'local', seq: 0, fullAt: now }, savedAt: now, offline: false }
  },
  // This computer's service is free to read, so the page follows it.
  refreshMs: 4000,
}

/** The local service's dashboard (src/dashboardPage.ts). The hosted one is src/routes/dashboard.tsx. */
function LocalDashboard() {
  const [period, setPeriod] = useState<DashboardPeriod>('day')
  return (
    <DashboardPage
      source={SOURCE}
      period={period}
      onPeriod={setPeriod}
      bar={(controls) => (
        <header className="titlebar">
          <a className="logo-btn" href="/" aria-label="Living Plan">
            <img className="titlebar-logo" src="/favicon.png" alt="" width={29} height={29} />
          </a>
          <h1 className="brand">Dashboard</h1>
          <div className="chrome-tools">
            <DesktopModeSwitch host="local" />
            {controls}
            <a className="titlebar-action" href="/">
              <span>
                Running<span className="dash-running-word"> plans</span>
              </span>
            </a>
          </div>
        </header>
      )}
    />
  )
}

registerServiceWorker()
hideBarsOnScroll()
const root = document.getElementById('dashboard-root')
if (root)
  createRoot(root).render(
    <QueryProvider>
      <LocalDashboard />
    </QueryProvider>,
  )
