# Changelog — 2026-12-25

## 2.43.2

**PR:** [#229](https://github.com/marco-calderon/visual-living-plan/pull/229)

**Bump:** patch

### Summary

Leaving a page in Safari no longer causes a hidden browser error.

### Bugs fixed

- Safari takes back a page's lock on unsent changes when you leave the page. The app now expects this instead of failing with an unhandled `DOMException`, and a page you come back to asks for the lock again before it sends anything.

### Improvements

- A browser error report with an unrecognized message now keeps the kind of error, such as `AbortError`, from a fixed list. The message itself is still removed.

### Notes

No registry restart is needed.
