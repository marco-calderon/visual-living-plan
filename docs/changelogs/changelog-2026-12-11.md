# Changelog — 2026-12-11

## 2.38.1

**PR:** [#216](https://github.com/marco-calderon/visual-living-plan/pull/216)

**Bump:** patch

### Summary

The browser tab icon now has a dark version too: with the system in dark mode, tabs show the Cycle mark in light gray on a near-black circle.

### Improvements

- A new `favicon.svg` tab icon switches between the white tile and a `#1c1c1c` tile with a `#f5f5f5` mark through `prefers-color-scheme`. Pages list it last, sized `any`, so Chrome, Edge, and Firefox use it. Browsers that don't read SVG icons keep the PNG and ICO icons.

### Notes

Installed web app icons stay light: the web app manifest has no dark variant, and iOS does not take a dark home screen icon from web apps. `bun run icons` writes the SVG with the other icons. The shell cache name is 2.38.1.

## 2.38.0

**PR:** [#215](https://github.com/marco-calderon/visual-living-plan/pull/215)

**Bump:** minor

### Summary

The Mac app has a dark mode icon. On macOS 26 and later, with the icon style set to Dark, the Dock, Finder, and Launchpad show a dark icon with a light mark.

### New features

- A dark appearance for the Mac app icon: a near-black body with a near-white Cycle mark. It ships as an Icon Composer icon (`src-tauri/icons/AppIcon.icon`), compiled into the app's `Assets.car` by the release build. macOS 26 also derives the tinted and clear styles from it.

### Notes

macOS 13 to 15 keep the current light icon from the `.icns`. The desktop build now runs on GitHub's macOS 26 runner, compiles the icon with Xcode 26's actool itself (the bundler's own actool run crashes), and stops if the app comes out without it. Apps built locally with `desktop:build` keep the light icon only. `bun run desktop:icons` writes the new icon with the others. The shell cache name is 2.38.0.

## 2.37.2

**PR:** [#214](https://github.com/marco-calderon/visual-living-plan/pull/214)

**Bump:** patch

### Summary

Pushing to the `releases` branch now publishes a release by itself: the GitHub release, the npm package, and the Mac app.

### Improvements

- A push to `releases` (for example `git push origin main:releases`, or a merged pull request into `releases`) runs the tests, then publishes GitHub release `vX.Y.Z` for package.json's version at that commit, titled "Living Plan X.Y.Z", with this changelog's section for the version as its text.
- The same run publishes to npm and builds, signs, and attaches the Mac app and its update files, as a release published by hand does.
- A commit that already has its tag is not released again. A version already released from another commit stops the run with a message to bump the version.

### Notes

Modelled on Decision Deck's Auto release workflow. The npm publish stays in `publish.yml`, so the trusted publisher on npm needs no change. Publishing a release by hand on GitHub still works. The shell cache name is 2.37.2.

## 2.37.1

**PR:** [#213](https://github.com/marco-calderon/visual-living-plan/pull/213)

**Bump:** patch

### Summary

Plans that could not be saved for offline reading are no longer counted as saved, and the comment popup shows each comment's state with an icon.

### Bugs fixed

- A plan whose snapshot or page failed to load while saving for offline reading is no longer recorded as saved. It is tried again after the usual 10 minutes, without being fetched on every dashboard poll.
- After an app update replaces the shell cache, owned plans are saved into the new cache on the next sync instead of waiting up to 10 minutes.

### Improvements

- Pending and Addressed comments show a circle and a check icon beside their state, and a pending agent message in the tray shows a circle like the other states.
- The comment field uses a shared `Textarea` component.

### Notes

Carries over the remaining parts of #86 and #131, which were written against 1.x and are closed in favour of this release. No registry restart needed beyond the usual version check. The shell cache name is 2.37.1.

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
