# Architecture decisions

Decisions are numbered in the order they were made. Superseded decisions stay here so later changes are readable.

| ADR | Date | Status | Decision |
|---|---|---|---|
| [0001](0001-one-server-per-plan.md) | 2026-10-09 | Superseded by 0004 | One HTTP server per living plan |
| [0002](0002-shared-registry-catalog.md) | 2026-10-10 | Superseded by 0004 | A shared registry only catalogs plan processes |
| [0003](0003-agent-event-stream.md) | 2026-10-10 | Accepted | Push user submissions to the agent on an event stream |
| [0004](0004-one-plan-service.md) | 2026-10-10 | Accepted | One machine service hosts every plan |
| [0005](0005-private-server-escape-hatch.md) | 2026-10-10 | Accepted | `--no-registry` keeps a private one-plan server |
| [0006](0006-session-durability.md) | 2026-10-10 | Accepted | Persist sessions, idle them out, restart on version change |
| [0007](0007-serve-stays-a-client.md) | 2026-10-11 | Accepted | `serve` stays a client and hears that plan's submissions |
| [0008](0008-dashboard-window-query.md) | 2026-10-12 | Accepted | Dashboard period filters run inside the finished-run query |
| [0009](0009-plan-part-comments.md) | 2026-10-13 | Accepted | Comments on plan parts use the same agent event stream |
| [0010](0010-local-hostname.md) | 2026-10-15 | Superseded by 0016 | Loopback plans are published as living-plan.local |
| [0011](0011-live-session-mode.md) | 2026-10-15 | Accepted; review re-entry updated by 0034 | Session mode is live on the open tab, and review leaves the plan open |
| [0012](0012-submission-delivery.md) | 2026-10-17 | Accepted; `serve` default updated by 0035 | Submissions are stored with `delivered_at` and the CLI exits after printing them |
| [0013](0013-iterate-keeps-review.md) | 2026-10-18 | Accepted; review re-entry updated by 0034; delivered comments in progress by 0035 | Iterate leaves the session in review and comments record an outcome |
| [0014](0014-comment-replies.md) | 2026-10-19 | Accepted; opening the tray replaced by 0048 | An agent reply is stored on the comment and shown on its thread |
| [0015](0015-service-logs.md) | 2026-10-22 | Accepted | Diagnostic logs are files under the config home, by day and by plan |
| [0016](0016-loopback-address.md) | 2026-10-22 | Accepted | Loopback plans are published as 127.0.0.1 |
| [0017](0017-xdg-config-home.md) | 2026-10-27 | Accepted | Machine config, registry, and logs live under ~/.config/living-plan |
| [0018](0018-markdoc-plan-tags.md) | 2026-10-27 | Superseded by 0020 | Plan entries are Markdoc tags, rendered to the existing section HTML |
| [0019](0019-lan-publishing.md) | 2026-10-28 | Accepted | LAN publishing is opt-in and does not replace the loopback URL |
| [0020](0020-mdx-plan-page.md) | 2026-10-28 | Accepted; fence rewrite superseded by 0021 | The plan page is the MDX React app; Markdoc is not on the render path |
| [0021](0021-mdx-plan-entries.md) | 2026-10-28 | Accepted | Agents author MDX components; Markdoc tags and YAML entry fences are not parsed |
| [0022](0022-opt-in-cloud-host.md) | 2026-10-30 | Accepted; page host updated by 0023; viewer cookie superseded by 0028 | `--cloud` hosts a plan on a signed-in Worker; the local service stays the default |
| [0023](0023-tanstack-start-page.md) | 2026-10-30 | Accepted | TanStack Start is the web application; the browser still compiles MDX |
| [0024](0024-one-plan-store.md) | 2026-11-01 | Accepted; plan tables updated by 0025 | One SQLite store for local plans and D1 for hosted plans; Elysia on every HTTP route |
| [0025](0025-one-plan-schema.md) | 2026-11-01 | Accepted | One plan schema for the local registry and D1, with configuration in `meta` |
| [0026](0026-browser-offline-store.md) | 2026-11-02 | Accepted | The browser keeps a device copy of the open plan; the registry, D1, and the Durable Object stay the authority |
| [0027](0027-offline-dashboard-and-owned-plans.md) | 2026-11-02 | Accepted | The installed app opens the dashboard offline, and this device keeps the account's plans |
| [0028](0028-owner-only-hosted-plans.md) | 2026-11-03 | Accepted | Hosted plans open only for the owning account; the signed view link is retired |
| [0029](0029-page-stream-catches-up.md) | 2026-11-05 | Accepted | A plan page catches up from `hello` after a drop, and the host merges execution start, push, and stop |
| [0030](0030-agent-presence.md) | 2026-11-06 | Accepted | A plan is active only while an agent holds its agent stream open; the page and the dashboard follow each connect and drop |
| [0031](0031-agent-slots.md) | 2026-11-07 | Accepted | The tier caps plans with an agent listening, not open plans; the Worker checks it when an agent connects |
| [0032](0032-storage-limit.md) | 2026-11-07 | Accepted | Each account has a storage limit for saved versions; deleting a plan from the dashboard frees its storage |
| [0033](0033-page-editor.md) | 2026-11-07 | Accepted; editing moved into each block by 0040 | A person edits a local or hosted plan on the page as a draft on their device, and Publish makes a new version; the agent hears an `edit` event |
| [0034](0034-listeners-reconnect-across-modes.md) | 2026-11-11 | Accepted | Waiting commands reconnect after drops and restarts; one `events --follow` prints every mode change; entering review keeps an unread verdict |
| [0035](0035-six-plan-commands.md) | 2026-11-11 | Accepted; commands removed by 0059 | Six commands drive a plan, named by its file; `serve` returns; `reply` answers and closes a comment; after approval the run follows the file |
| [0036](0036-desktop-app.md) | 2026-11-11 | Accepted; plans open in it by 0037; setup, hosted plans, and the title bar by 0038; updates by 0041 | The desktop app is a Tauri window on the local plan service; it ships the bundled CLI and Bun, and uses a running service of any version |
| [0037](0037-plans-open-in-the-desktop-app.md) | 2026-11-11 | Accepted; hosted pages and in-window links added by 0038 | A plan opens in the desktop app through `living-plan://plans/<id>` when it is installed; otherwise the browser, where the installed web app claims the link |
| [0038](0038-desktop-setup-and-cloud.md) | 2026-11-11 | Accepted | The desktop app has a setup screen, opens local or hosted plans, installs the CLI and the agent skill, and uses the page toolbar as its title bar on macOS; pages reach it through `living-plan://` links, not an API |

| [0039](0039-document-first-page.md) | 2026-11-13 | Accepted; block Edit opens in place by 0040 | The plan page reads as a document: prose blocks have no card, data views (file tree, endpoint, data model, JSON, annotated code) are their own blocks, any block can carry `locked`, and each block opens the editor from its own Edit |
| [0040](0040-edit-in-place.md) | 2026-11-13 | Accepted | The page is the editor: each block opens its own editor in place from its Edit or +, Done keeps the change on the device, and Apply changes makes the version; the toolbar Edit and the whole-page editor are gone |
| [0041](0041-desktop-app-updates.md) | 2026-11-18 | Accepted; notices in the window by 0042 | The desktop app updates itself from GitHub releases with Tauri's updater: a signed `.app.tar.gz` per Mac architecture and `latest.json` on the newest release, checked after launch and every 6 hours, then a restart prompt |
| [0042](0042-update-notices-and-whats-new.md) | 2026-11-18 | Accepted | The desktop app shows its update as a lasting toast in the page, with download progress and Restart now, and shows What's new once per newer minor version in the Settings modal's frame; both are the app's own script in a shadow root, and answer through `living-plan://` links |
| [0043](0043-mcp-server.md) | 2026-12-02 | Accepted | The plan service also answers MCP at `/mcp` with six tools that match the six commands, and signs agents in with a built-in OAuth 2.1 server: registration, a consent page only a browser on this machine can answer, PKCE, and refresh tokens kept in `mcp-oauth.sqlite` |
| [0044](0044-hosted-mcp-server.md) | 2026-12-03 | Accepted | The hosted Worker answers MCP at `/mcp` for account plans, with the signed-in account as the consent gate, tokens bound to the account in D1, and the six tools by plan id and source. Settings, then Agents, puts the MCP server first with steps for each agent, and the CLI second |
| [0045](0045-mcp-tasks-for-wait.md) | 2026-12-06 | Accepted | `wait_for_events` answers a 2026-07-28 client that declares the `io.modelcontextprotocol/tasks` extension with a task it polls, so the agent is not blocked while the person decides. The service runs the wait in the background; the Worker keeps the task in D1 and looks at the plan on each poll. Other clients keep the blocking call |
| [0046](0046-web-push.md) | 2026-12-11 | Accepted | The hosted app sends Web Push to the installed web app when the agent puts a plan up for review, replies to a comment, or addresses one, and no page has the plan open. The Worker encrypts (RFC 8291) and signs (RFC 8292) each push itself with a VAPID key it keeps in D1, as Decision Deck does. Settings, then Notifications, turns it on for a device |
| [0047](0047-browser-errors-to-posthog.md) | 2026-12-24 | Accepted | The hosted pages send uncaught errors, rejected promises, and errors React catches to PostHog when the build has a key. Each report is rebuilt from a list of allowed fields, so it carries no plan id, title, or text. The local service, CLI, and desktop app never report |
| [0048](0048-messages-pane.md) | 2026-12-27 | Accepted | The Messages chat on a plan page is a pane on the left or right that the plan makes room for, and the lower half of the window on a phone. The person opens it; a reply that arrives while it is closed marks the button. Side, width, and open or closed are kept in the browser |
| [0049](0049-plan-projects.md) | 2026-12-27 | Accepted | The dashboards group plans by project. A project is a name on the plan, not a record of its own: the person's choice on the dashboard, else `project:` in the plan, else the Git repository name on the local service. Both are kept in `plans.meta`, with no migration |
| [0050](0050-manage-projects.md) | 2026-12-28 | Accepted | A project can be renamed, merged into another, or removed on both dashboards, without a projects table. The plans it has get the new name as the person's choice, and a saved rename covers the names agents write later. `list_projects` gives agents the names in use. On phones the project dialogs are bottom drawers |
| [0051](0051-move-plans-between-projects.md) | 2026-12-28 | Accepted | Plans move between projects by drag, with a mouse or a finger, or several at a time from a selection, through one request. A project can exist without plans: its name is saved in `user_settings.meta.projectsCreated`. Both dashboards run the same drag code, without a library |
| [0052](0052-progress-page.md) | 2026-12-28 | Accepted | A Progress page shows every plan's steps by project: as lines whose rows open a diagram, or as one canvas that ends where its content ends. A small copy of each plan's workflow is saved in `plans.meta.steps` when its progress changes, with no migration, and the dashboard's query leaves it out |
| [0053](0053-changed-plans.md) | 2026-12-28 | Accepted | A device keeps one copy of the account's plans. Triggers in D1 number each change of a plan, and `GET /api/account/changes` answers only the plans that changed after the number the device has. The browser builds every period and the Progress page from the copy |
| [0054](0054-live-plan-list.md) | 2026-12-28 | Accepted | One Durable Object for each account holds a hibernating WebSocket to its open dashboards and Progress pages. A write to a plan tells it, the message has no plan data, and the page then asks for the changes. It replaces the 1-minute refresh |
| [0055](0055-one-dashboard.md) | 2026-12-28 | Accepted | The General and Detailed views of ADR 0052 replace the dashboard, on both servers, as one React page at `/dashboard`. `/progress` redirects. Plan actions are in the open row, the list has 30 days of finished plans, and the period changes only the activity numbers. It replaces the local dashboard without React |
| [0056](0056-time-filter.md) | 2026-12-29 | Accepted | One time filter, All, Today, This week, or This month, for General, Detailed, and the activity numbers. It is exact, works in the browser from the plans the page has, and is kept on the device |
| [0057](0057-project-filter.md) | 2026-12-29 | Accepted | The filter of ADR 0056 also has the projects. Any number of them can be on, both views and the numbers follow, and the device keeps the choice |
| [0058](0058-project-looks.md) | 2026-12-29 | Accepted | Each project has a color and an icon from a fixed set, a gray folder until the person chooses. They are kept by project name in the settings, edited in *Edit project* or from the section's icon |
| [0059](0059-mcp-only.md) | 2026-12-31 | Accepted | The `live-plan` command and the npm package are gone. Agents use the MCP server of the Mac app's service or of an account, and Settings has the agent list and network sharing |

Add the next decision as `0060-short-name.md` and link it in this table. Record the date, the status, what was decided, and what it replaced.
