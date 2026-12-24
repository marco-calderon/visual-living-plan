/**
 * Sends errors on the hosted pages to PostHog (ADR 0047). Only `src/client.tsx` starts it, so the local
 * service and the CLI never do.
 *
 * It listens itself instead of turning on PostHog's own capture, which loads more code from PostHog
 * and can be switched on from its dashboard. PostHog loads after the page, and the errors thrown
 * before then wait for it.
 */
import { cleanErrorEvent, type ErrorEvent } from './errorReportCleanup'
import type { ErrorReporting } from './errorReportingSettings'

/** One broken page must not use up the month's free errors. */
export const MAX_REPORTS = 20

export type SendError = (error: unknown, handled: boolean) => void

export type ReportCaughtError = (error: unknown) => void

type ErrorPage = {
  addEventListener(type: 'error', listener: (event: { error?: unknown }) => void): void
  addEventListener(type: 'unhandledrejection', listener: (event: { reason?: unknown }) => void): void
}

/** The router throws these to change page. They are not failures. */
function isNavigation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  return error instanceof Response || (error as { isNotFound?: unknown }).isNotFound === true
}

/** Listens for errors at once and returns the reporter for the ones React catches. */
export function startErrorReporting(page: ErrorPage, load: () => Promise<SendError>): ReportCaughtError {
  const seen = new WeakSet<object>()
  const waiting: Array<[unknown, boolean]> = []
  let send: SendError | null = null
  let count = 0

  const report = (error: unknown, handled: boolean) => {
    if (isNavigation(error)) return
    if (error && typeof error === 'object') {
      if (seen.has(error)) return
      seen.add(error)
    }
    if (count >= MAX_REPORTS) return
    count += 1
    if (send) send(error, handled)
    else waiting.push([error, handled])
  }

  page.addEventListener('error', (event) => {
    // No error object means another site's script or a browser notice, with nothing to look into.
    if (event.error != null) report(event.error, false)
  })
  page.addEventListener('unhandledrejection', (event) => report(event.reason, false))

  load().then(
    (ready) => {
      send = ready
      for (const [error, handled] of waiting.splice(0)) ready(error, handled)
    },
    // Blocked or offline. The page works the same without it.
    () => undefined,
  )
  return (error) => report(error, true)
}

/** Everything but errors is off, and nothing is stored on the device. */
export function posthogOptions(reporting: ErrorReporting, origin: string) {
  return {
    api_host: reporting.host,
    persistence: 'memory' as const,
    disable_persistence: true,
    person_profiles: 'never' as const,
    before_send: <Event extends ErrorEvent>(event: Event | null) => cleanErrorEvent(event, reporting, origin),
    autocapture: false,
    rageclick: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_performance: false,
    capture_exceptions: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    // Also stops the request for PostHog's remote settings, which could turn features back on.
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    save_referrer: false,
    save_campaign_params: false,
  }
}

export async function loadPostHog(reporting: ErrorReporting): Promise<SendError> {
  // The slim build has no recorder, surveys, or flags in it.
  const { ErrorTrackingExtensions, posthog } = await import('./posthogClient')
  posthog.init(reporting.key, {
    ...posthogOptions(reporting, window.location.origin),
    __extensionClasses: ErrorTrackingExtensions,
  })
  return (error, handled) => {
    posthog.captureException(error, { handled })
  }
}
