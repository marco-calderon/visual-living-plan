# Changelog — 2026-12-24

## 2.43.0

**PR:** [#227](https://github.com/marco-calderon/visual-living-plan/pull/227)

**Bump:** minor

### Summary

The hosted app can report browser errors to PostHog, so a broken page can be found and fixed. It is off until the host adds a PostHog key.

### New features

- With a PostHog key in the build settings, an uncaught error, a rejected promise, or a React error on a hosted page sends one report with the app name, the environment, and the version. Nothing else is tracked, and nothing is stored in the browser.
- A report never carries a plan id, title, text, comment, token, or email address. An error message the app does not recognize is removed, and the stack trace says where it happened.

### Notes

The local service, the command line, and the Mac app never send reports. To turn reporting on for a host, see "Browser errors" in `docs/cloud-host.md`.
