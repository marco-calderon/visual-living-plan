import { createRoot } from 'react-dom/client'
import { DesktopModeSwitch } from '../../src/DesktopModeSwitch.tsx'
import { hideBarsOnScroll } from '../../src/hideBars.ts'
import { registerServiceWorker } from '../../src/registerServiceWorker.ts'
import type { ProgressPayload } from '../../src/planSteps.ts'
import { QueryProvider } from '../queryClient.tsx'
import { ProgressPage, type ProgressRead } from './ProgressPage.tsx'

/** This computer's service is free to read, so the page follows it as the local dashboard does. */
const REFRESH_MS = 4000

async function read(): Promise<ProgressRead> {
  const response = await fetch('/api/progress', { cache: 'no-store' })
  if (!response.ok) throw new Error('Could not read the progress of the plans.')
  return { body: (await response.json()) as ProgressPayload, savedAt: Date.now(), offline: false }
}

/** The local service's Progress page (src/progressPage.ts). The hosted one is src/routes/progress.tsx. */
function LocalProgress() {
  return (
    <ProgressPage
      read={read}
      refreshMs={REFRESH_MS}
      bar={(controls) => (
        <header className="titlebar">
          <a className="logo-btn" href="/" aria-label="Living Plan">
            <img className="titlebar-logo" src="/favicon.png" alt="" width={29} height={29} />
          </a>
          <h1 className="brand">Progress</h1>
          <div className="chrome-tools">
            <DesktopModeSwitch host="local" />
            {controls}
          </div>
        </header>
      )}
    />
  )
}

registerServiceWorker()
hideBarsOnScroll()
const root = document.getElementById('progress-root')
if (root)
  createRoot(root).render(
    <QueryProvider>
      <LocalProgress />
    </QueryProvider>,
  )
