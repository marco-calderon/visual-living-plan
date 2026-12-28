# ADR 0048: The Messages chat is a pane beside the plan

- Status: Accepted
- Date: 2026-12-27
- Replaces: the part of [ADR 0014](0014-comment-replies.md) that opens the messages tray when a reply arrives

## Context

The messages to the agent were in a tray that floated over the lower right of the plan. It opened when the pointer passed over its button and when a reply arrived, so it covered text the person was reading. Marco asked for a pane on the left or the right that the plan makes room for, tried it in a mockup, and chose the phone layout, the default side, and what a reply does.

## Decision

- **The plan makes room.** The page scrolls the window and has parts fixed to it, so the pane does not wrap the page. `client/messagesPane.ts` publishes the pane's size on the root element as `--pane-left`, `--pane-right`, and `--pane-bottom`. `src/planPage.css` keeps the column and every fixed part clear of them.
- **The room decides the layout, not the window.** `data-pane-room` says what fits beside the pane: phone-sized blocks, the column alone, or the contents too.
- **The person opens and closes it.** It opens with a click on the Messages button, not on hover, and stays open while they work in the plan. A reply that arrives while it is closed marks the button with "New reply". The pane opens on that reply.
- **Side, width, and open or closed are kept in the browser** (`localStorage`), not in the account, because the better side depends on the screen. The default is closed, on the right, 360px wide. It goes from 300 to 560px, and the plan keeps at least 400px.
- **Below 720px it is a sheet** on the lower half of the window, and the plan scrolls above it. A drag takes it to full height or closes it. A phone always starts with the plan alone.
- **The reading place holds.** When the plan wraps to another width, the block at the top of the view stays there, until the person scrolls.

## Consequences

- A new part fixed to the window on a plan page must use the pane variables, or the pane covers it. `e2e/messages-pane.spec.ts` lists the parts it checks.
- Media queries on the window's width do not see the pane. A block that needs a phone layout also needs it under `data-pane-room="compact"`.
- A reply no longer opens anything by itself, except the comment box of a plan part, as ADR 0014 says.
