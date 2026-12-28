# Changelog — 2026-12-27

## 2.49.0

**PR:** [#237](https://github.com/marco-calderon/visual-living-plan/pull/237)

**Bump:** minor

### Summary

Messages to the agent read like a chat: the oldest at the top, and the newest right above the box you type in.

### Bugs fixed

- The Messages panel and the comment box on a plan part listed the newest message at the top, far from the message box, while agent replies under a message ran the other way. Both now list messages in the order they were sent.
- Messages waiting to be sent could show above ones already sent when the device clock was behind. They are now always last until they are sent.

### Improvements

- Both lists open on the newest message and stay on it as messages and replies arrive. When you scroll up to read, they stay where you are until you send a message or scroll back down.
- When a reply opens the Messages panel or the comment box on a plan part, that reply is in view, also when it answers an old message.
- Opening the comment box on a part that has comments puts the cursor in the message field, not on an older comment's *Mark addressed* button. On a touch screen the keyboard stays closed.
- The note sent with an *Iterate* review sits below the newest comment it was sent with.

### Notes

This replaces the newest-first order from 2.32.2. No registry restart is needed for hosted plans. Local plan pages change once the service runs this version.
