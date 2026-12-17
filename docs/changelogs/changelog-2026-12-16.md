# Changelog — 2026-12-16

## 2.38.3

**PR:** (link once known)

**Bump:** patch

### Summary

Tables on iPhone and iPad show their text at the same size as the rest of the plan.

### Bugs fixed

- Safari on iPhone enlarged the text in some table cells, mostly in tables wider than the screen, so cells showed much bigger text than the page around them. Every page now turns off Safari's automatic text enlarging (`text-size-adjust: 100%`), so sizes stay as written.

### Notes

No migration or registry restart needed.
