# ADR 0054: The host tells open pages when a plan changed

- Status: Accepted
- Date: 2026-12-28

## Context

The hosted dashboard and the Progress page read the account's plans once a minute while someone used them. A change showed up to a minute late, and most reads found nothing new. Since [ADR 0053](0053-changed-plans.md) a page can ask for only what changed, but it did not know when to ask. Marco wants the pages to listen, so a status change shows at once, and wants no refresh timer (PLAN-22).

## Decision

- **One Durable Object for each account.** `AccountObject` holds a hibernating WebSocket to every open page of the account, at `GET /api/account/live`. The Worker checks the session before it connects a page. The object stores nothing and sleeps while no plan changes.
- **The message has no plan data.** It says that something changed, and the page asks `GET /api/account/changes`. So one path brings the data, the session is checked each time, and a message that arrives twice or late does no harm.
- **The writer tells the object after its last D1 write.** `announceAccount` and `announcePlan` in `src/host/accountLive.ts`. A failed notice never fails the write.
- **The page also reads when the connection opens, when it becomes visible, and when the network returns.** So a lost message is not a lost change. A read that fails is tried again, after up to a minute. A hidden page keeps its connection and reads only when it is visible. A hidden page that loses the connection opens it again then, and a page whose person is signed out stops until someone uses it.
- **No refresh timer.** The Refresh button stays. A clock in the page moves "5m ago" and the periods each minute, from the plans the page has.
- **The local service is not changed.** Its reads are free, and its pages keep their own timer.

## Consequences

- An open page with no changes reads no D1 rows for the lists. The offline copy still checks for changes when it is 10 minutes old.
- New code that writes a plan row or a project must call `announceAccount` or `announcePlan` after it. A write that forgets shows only when the page reads again. `test/accountLive.test.ts` lists the writes.
- An agent that connects or disconnects is a notice. The lease it renews each minute is not. When the plan object finds at its alarm that the agent is gone without a close, it saves that and sends the notice.
- An account can have 50 open pages. One more page closes the oldest connection, which connects again when someone comes back to that page or clicks in it.
- After the deploy that adds the class, Cloudflare does not roll the Worker back to a version before it. Go back with a new deploy.
- Each Worker Preview has one more Durable Object namespace.
