/** PostHog's slim build and its error support, as one chunk `src/errorReporting.ts` loads on demand. */
import { posthog } from 'posthog-js/dist/module.slim.no-external'
import { ErrorTrackingExtensions } from 'posthog-js/dist/extension-bundles'

export { ErrorTrackingExtensions, posthog }
