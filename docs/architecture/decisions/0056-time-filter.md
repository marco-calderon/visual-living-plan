# ADR 0056: One time filter for the dashboard

- Status: Accepted
- Date: 2026-12-29
- Replaces: "The list does not depend on the period" in [ADR 0055](0055-one-dashboard.md)

## Context

*Today*, *Week*, and *Month* changed only the activity numbers. Marco asked for a filter by day, week, and month that General and Detailed share (PLAN-31).

## Decision

- **One filter.** A menu beside the view buttons has All, Today, This week, and This month. Both views, the tabs' counts, the project sections, and the activity numbers follow it. The numbers no longer have a period of their own.
- **A plan is in a period when it was last used in it.** `lastUsedAt` decides, as it does for the numbers. Weeks start on Monday, and days are those of the person's time zone.
- **The filter is exact.** An open plan last used before the period is hidden, also when it waits for an answer. *Open plans* and *Questions waiting* in the numbers still count every open plan.
- **It works in the browser.** `plansByRange` in `src/planSync.ts` filters the plans the page has. No request is made.
- **The device keeps the choice,** with the view, in `living-plan-progress`. The first visit shows Today, and so does a device that has no chosen period (since 2.65.0; before, it was All). Versions before that saved All as `range` with every choice, also when nobody chose it, so a saved `range` of All does not count. A chosen period is saved as `period`. The hosted page no longer puts the period in its address.

## Consequences

- The page knows only the last use of a plan. A plan used last week and again today is in Today, so a list of an earlier week would not be complete. There is no way back to earlier periods.
- Search still finds plans of every period.
- The numbers count the plans of the page, each once, so they agree with the list. `GET /api/progress` no longer sends numbers of its own, which counted every run of a local plan. *Work time* and *Phases done* of a local plan are those of its last run.
- The list goes back 30 days, or to the start of the month on the 31st.
- `GET /api/dashboard` and the terminal dashboard keep their period.
