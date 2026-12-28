# Changelog — 2026-12-28

## 2.51.1

**PR:** [#242](https://github.com/marco-calderon/visual-living-plan/pull/242)

**Bump:** patch

### Summary

A hosted plan stays open for changes until you or an agent closes it, however long nobody uses it.

### Bugs fixed

- A hosted plan that nobody used for 6 hours (1 hour on the free tier) refused every answer, comment, and mode change, while the page and the dashboard showed it as open. Plans no longer close on their own, and the ones that did open again the next time you or an agent uses them.
- When the comment button is refused, the page now says why. Before, only a count of failed changes showed in the top bar.
- An agent that publishes to a closed plan is told that the plan is closed, not that you changed it on the page.

### Notes

Plans you or an agent closed stay closed. `GET /api/account/usage` no longer returns `idleMs`. No registry restart is needed for hosted plans.
