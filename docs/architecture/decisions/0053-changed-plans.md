# ADR 0053: A device keeps one copy of the plans and reads only what changed

- Status: Accepted
- Date: 2026-12-28

## Context

The hosted dashboard and the Progress page each read every plan of the account once a minute. For an account with 119 plans one dashboard read cost about 477 D1 rows, and nearly all of them were the same as a minute before. The dashboard also kept a copy for each period, and the Progress page kept a third kind. Marco asked for pages that open from the copy on the device and get only the changes (PLAN-21).

## Decision

- **Triggers number each change.** Migration `0005_plan_changes.sql` keeps one counter for each account in `plan_changes`. Triggers on `plans` and `plan_versions` give the changed plan the next number in `plans.changed_seq`. Many places write a plan row, and a trigger cannot be forgotten by a new one.
- **What no page shows is not a change.** An agent that is connected renews its lease each minute, and a measurement that failed is noted on the row. The triggers skip both.
- **Connected agents are listed in every answer.** A lease that runs out writes nothing, so no change can tell a device about it. The answer names the plans an agent holds now, found through a partial index that has only those plans.
- **One request.** `GET /api/account/changes?account=<id>&after=<number>` answers with the plans that changed after that number, the ids of deleted ones, the projects the person made, and the new number. Without a valid number, or with the number of another account, it answers with every plan and `full: true`.
- **One copy.** `src/planSync.ts` applies the answer to the copy in the device store. The browser builds Today, Week, Month, and the Progress page from it with the same `buildDashboard` the local service uses, in its own time zone. A change of period reads nothing. The open page also keeps its last copy in memory and uses the newer of the two, so a device store that stops keeping rows does not make each read a full one.
- **Every plan is read again once a day,** and while older plans are still being measured. A copy that went wrong is repaired then.
- **The mode and the verdict are saved on the row.** A mode change and a review now save the plan's progress, its mode, and its last verdict, as an answer does.

## Consequences

- A read with no change costs one row for the number, and one for each plan with an agent on it. One changed plan costs about four more, instead of 480 for 120 plans. A change costs about four rows written instead of one.
- The migration must run on `living-plan` and `living-plan-preview`. Until it does, each read is a full one, so the pages work.
- `GET /api/account/dashboard` and `GET /api/account/progress` stay for pages opened before 2.56. They can go in a later version.
- A page asks `GET /api/account?plans=none`, which skips the list of open plans. The CLI still gets the list.
- When a page asks is in [ADR 0054](0054-live-plan-list.md): the host tells it that a plan changed.
