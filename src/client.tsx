import { StrictMode, startTransition } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { StartClient } from '@tanstack/react-start/client'
import { startOfflineEngine } from '../client/offline/engine.ts'
import { desktopInfo } from './desktopBridge.ts'
import { loadPostHog, startErrorReporting } from './errorReporting.ts'
import type { ErrorReporting } from './errorReportingSettings.ts'
import { hideBarsOnScroll } from './hideBars.ts'
import { registerServiceWorker } from './registerServiceWorker.ts'

/** Set by vite.config.ts. Null without a PostHog key, and the build then drops the PostHog code. */
declare const __ERROR_REPORTING__: ErrorReporting | null

// First, so an error in the lines below is reported too. A desktop app window reports nothing.
const reportCaughtError =
  __ERROR_REPORTING__ && !desktopInfo() ? startErrorReporting(window, () => loadPostHog(__ERROR_REPORTING__!)) : null

// TanStack Start serves this file as the browser entry when it exists.
// origin/main had no src/client.tsx, so the package default entry shipped.
// That default only hydrates StartClient. Registration stays here, in the entry
// the browser actually runs. The local plan bundle registers from client/main.tsx.
registerServiceWorker()
hideBarsOnScroll()
void startOfflineEngine()

startTransition(() => {
  hydrateRoot(
    document,
    <StrictMode>
      <StartClient />
    </StrictMode>,
    reportCaughtError
      ? {
          // This replaces React's own handler, so it writes to the console as React does.
          // An error no boundary catches reaches the window listener.
          onCaughtError: (error) => {
            console.error(error)
            reportCaughtError(error)
          },
        }
      : undefined,
  )
})
