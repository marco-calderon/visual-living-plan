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

## 2.50.0

**PR:** [#238](https://github.com/marco-calderon/visual-living-plan/pull/238)

**Bump:** minor

### Summary

The Messages chat is now a pane beside the plan, on the left or the right, and the plan moves to make room for it.

### Bugs fixed

- The Messages panel no longer covers the plan, and no longer opens when the pointer only passes over its button.
- A reply that arrived while the page was refreshing its copy of the plan could disappear for a moment, or until the next refresh. It now stays.

### Improvements

- The plan's text keeps its place while the pane opens, closes, changes side, or changes width.
- A reply that arrives while the pane is closed marks the Messages button with *New reply* instead of opening over the plan. The pane then opens on that reply.
- On a phone the pane takes the lower half of the screen and the plan scrolls above it. Drag it up for full height, or down to close it.

### New features

- Move the pane to the other side with the button in its header, and drag its edge to change its width. Each browser remembers the side, the width, and whether it was open.

### Notes

No registry restart is needed for hosted plans. Local plan pages change once the service runs this version.

## 2.51.0

**PR:** [#239](https://github.com/marco-calderon/visual-living-plan/pull/239)

**Bump:** minor

### Summary

The dashboard groups your plans by project, in sections you can collapse.

### New features

- Each project has its own section, on the local and the hosted dashboard. Projects with a question for you come first. A collapsed section still shows how many questions wait inside.
- *Move to project* in an open row puts a plan in another project, a new one, or none. Your choice stays when the agent publishes a new version.
- Agents name the project with `project:` in the plan's frontmatter. Without it, a local plan goes under its Git repository name.
- *Group by project* in the options menu turns the sections off. Each device remembers this, and which sections are collapsed.

### Improvements

- Dashboard search finds plans by their project name, and shows the project in the results.
- `serve_plan` on an account asks the agent for a project when the plan names none, and lists the names already in use.

### Notes

Hosted plans from before this version are under *No project* until the agent publishes them again or you move them. Finished local plans from before this version are under the name of their Git folder. Local plans need the service to run this version.
