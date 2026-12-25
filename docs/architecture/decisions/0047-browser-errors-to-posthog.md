# ADR 0047: The hosted pages send browser errors to PostHog

- Status: Accepted
- Date: 2026-12-24

## Context

Cloudflare sees only errors on the server. `src/clientLog.ts` posts browser errors to `/api/logs`, but only on the local service. An error on a hosted page was not recorded anywhere. Marco chose PostHog's free plan. This app has its own PostHog project.

Plans are private. Their text can turn up in an error message, a stack, or the page address, and a plan can hold code that throws any string.

## Decision

- **Only the hosted browser entry starts it.** `src/client.tsx` calls `src/errorReporting.ts`. The local pages have their own entry, `client/main.tsx`. A page in a desktop app window reports nothing.
- **The key is a build setting.** `vite.config.ts` puts the key, host, environment, and version in the page. Without a key the build drops the PostHog code.
- **Our listeners, PostHog's sender.** The page listens for `error` and `unhandledrejection`, and React's `onCaughtError` covers errors a boundary catches. PostHog's own capture loads code from its servers and can be changed from its dashboard, so it is off, with every other feature. PostHog's slim build loads after the page, and earlier errors wait for it. A page sends at most 20 reports, so one broken page cannot use up the free plan's monthly errors.
- **Reports are rebuilt from a list of allowed fields.** `src/errorReportCleanup.ts` runs last, in `before_send`. A known browser or React message is replaced by fixed wording, and any other message is removed, except the kind of a DOMException, such as `AbortError`, from a fixed list. Only stack frames in this build's own files keep their place.
- **Nothing is stored.** PostHog runs with persistence off, so each page load has a new random id and no person profile.
- **Source maps go to PostHog from the production build only,** then are deleted from the output. A failed upload is logged and does not stop the deploy.

## Consequences

- Many reports read "Message removed", or "AbortError: Message removed" for a DOMException, which often has no stack. The type, the mapped stack, and the version have to explain them.
- PostHog's error count includes every page load as a separate user.
- A new PostHog field is not sent until it is added to the list.
- A visitor whose browser blocks PostHog sends nothing.
