# Changelog — 2026-12-26

## 2.48.0

**PR:** [#236](https://github.com/marco-calderon/visual-living-plan/pull/236)

**Bump:** minor

### Summary

Plan rows on the dashboard open and close with a smooth movement. The title opens the plan, and a click anywhere else on the row expands or collapses it.

### Improvements

- A row grows and shrinks over 200 ms, and the rows below move with it. Opening a second row closes the first in the same movement, and a click midway turns it around. With reduced motion turned on, rows open and close at once.
- Only the title's text opens the plan now. The ring, the space beside the title, the question count, the phases, the time, and the open row itself expand or collapse the row. A finished plan has no page, so its title does too.
- Text in an open row can be selected without closing it.

### Notes

This replaces the click rule from 2.46.0. No registry restart is needed for hosted plans. The local dashboard changes once its service runs this version.
