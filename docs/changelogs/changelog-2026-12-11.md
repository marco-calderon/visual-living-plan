# Changelog — 2026-12-11

## 2.37.0

**PR:** [#212](https://github.com/marco-calderon/visual-living-plan/pull/212)

**Bump:** minor

### Summary

The installed Living Plan web app can now notify you, with the app closed, when an agent puts a plan up for review, replies to your comment, or addresses one. Turn it on in Settings, then Notifications.

### New features

- Web Push for the hosted web app. The Worker encrypts and signs each push itself with its own VAPID key, as Decision Deck does, so no push library or third-party sender is involved ([ADR 0046](../architecture/decisions/0046-web-push.md)).
- Settings, then Notifications: turn notifications on for this device and send a test. On iPhone and iPad it explains adding the app to the Home Screen first.
- A tap on a notification opens the plan in the app, reusing a window already on it.

### Notes

- Also ships 2.36.2 (below), which was merged but not released on its own.
- No migration or secret to set. The push tables and the VAPID key are created in D1 on first use.
- No push is sent while a page has that plan open, since the page already shows the change.
- The local plan service does not send pushes yet.

## 2.36.2

**PR:** #211

**Bump:** patch

### Summary

A plan now opens with comments off, including in review. A first click reaches the plan instead of opening a comment, and the Comment button (or `C`) turns comments on.

### Improvements

- The part selector starts disarmed when a plan opens in review, and when the session moves into review. Comment mode still arms it.
