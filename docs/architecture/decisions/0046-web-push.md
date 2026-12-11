# ADR 0046: The hosted app sends Web Push to the installed web app

- Status: Accepted
- Date: 2026-12-11
- Follows: Decision Deck's Web Push (`WebPush.swift`, `web/src/push.ts`, `web/public/sw.js`)

## Context

The hosted app is installable as a web app (the manifest and shell worker in `src/webManifest.ts` and `src/shellWorker.ts`). A person who uses that app instead of the Mac app had no way to hear that an agent was waiting on them. They had to keep the plan open, or come back and look.

The moments that matter are the ones where the agent waits on the person, or answers them: a plan put up for review, a reply to their comment, and a comment the agent addressed. Each is a write the agent makes with its plan bearer, on the plan's Durable Object.

Decision Deck solved the same problem without a third-party push sender. The sender holds its own VAPID key, encrypts each push for the browser (RFC 8291, aes128gcm), signs it (RFC 8292), and posts it to the browser's push service (Apple, Google, or Mozilla), which sees only ciphertext.

## Decision

- **Same approach, on the Worker.** `src/webPush.ts` is a WebCrypto port of `WebPush.swift`: `encryptPush`, `vapidAuthorization`, and `pushRequest`. It runs on the Worker and in Bun, and is tested against the RFC 8291 Appendix A vector. No push library, no Firebase, no new Cloudflare project.
- **One VAPID key per host, in D1.** `src/host/pushStore.ts` makes the key the first time a signed-in page asks for it, with the request's origin as the VAPID `sub`, and keeps it in `push_keys`. Workers Builds does not run migrations, so `push_keys` and `push_subscriptions` are created on first use, as the MCP OAuth tables are. Previews use their own D1, so they get their own key. Nothing needs `wrangler secret put`.
- **Subscriptions belong to an account.** `GET`, `PUT`, and `DELETE /api/account/push` read the key and save or remove this browser's subscription. `POST /api/account/push/test` sends a test notice. A browser that signs in to another account moves to it. An account keeps at most 20 browsers; the oldest is dropped. A subscription the push service reports as gone (404, 410) is removed when a push fails.
- **The plan's Durable Object sends.** After a write that carries the plan bearer, `PlanObject.notifyOwner` builds the notice (`src/host/pushNotices.ts`) and sends it to the owner's browsers in `waitUntil`, so a write never waits on, or fails with, a push service:
  - `/internal/init` or `/api/mode` that enters review: "Ready for your review."
  - `/api/comments/:id/reply`: the reply, clipped to 140 characters.
  - `/api/comments/:id/address`: the comment, clipped.
  - The person's own writes never notify.
- **No push while a page has the plan open.** As in Decision Deck, a connected page already shows the change, so the object skips the push while any page socket on that plan is open. The dashboard has no plan socket, so a person on the dashboard still hears about a plan.
- **The shell worker shows every push.** `src/pushWorker.ts` turns the decrypted payload into a notification and opens its path on a tap: it focuses a window already on the plan, else moves the first window there, else opens one. It only opens paths on its own origin. Every push shows a notification, because iOS stops a subscription whose pushes show none.
- **Settings, then Notifications.** The hosted Settings dialog gets a Notifications section: a switch for this device, Send test, and on iPhone and iPad the steps to add the app to the Home Screen first (iOS allows push only there, from 16.4).

## Consequences

- A person with the installed web app, on any platform with Web Push, hears about review, replies, and addressed comments with the app closed.
- The push payload carries the plan title and a short excerpt. It is end-to-end encrypted to the browser; the push service sees only ciphertext and the host's VAPID public key.
- The local plan service does not send pushes. A loopback origin can install the app, but the local service would need its own key and subscriptions; that is a follow-up if people use the local web app without the Mac app.
- Losing the `push_keys` row invalidates every subscription. Browsers subscribe again the next time the person turns notifications on; `enablePush` replaces a subscription made with another key.
