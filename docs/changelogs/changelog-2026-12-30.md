# Changelog — 2026-12-30

## 2.66.0

**PR:** [#263](https://github.com/marco-calderon/visual-living-plan/pull/263)

**Bump:** minor

### Summary

The dashboard shows you what changed when an agent works on a plan.

### New features

- In General and in Detailed, a live change now moves. The line draws to the next step, plans and projects move to their new places, a new plan fades in, and a deleted plan fades out. The plan or step that changed is light blue for a moment.

### Bugs fixed

- In Detailed, all lines between the steps disappeared for a moment when a plan changed.

### Notes

With reduced motion set on your device, changes show at once. Local plans need the service to run this version.

## 2.66.1

**PR:** [#264](https://github.com/marco-calderon/visual-living-plan/pull/264)

**Bump:** patch

### Summary

The dashboard stays still when the first project comes or goes.

### Bugs fixed

- In General, the page scrolled 20 pixels when the first project came in or went away while you saw it.
