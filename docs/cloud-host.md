# Cloud host

This Worker is the opt-in host for `live-plan serve --cloud`. The local machine service is unchanged when that flag is omitted.

You need a Cloudflare account on the Workers Paid plan. Durable Objects are not on the free plan.

## Deploy

From the repository root:

```bash
npm run build:client
npx wrangler login
npx wrangler d1 create living-plan
```

`wrangler.jsonc` already names this deployment's database (`living-plan`, id `cd368c54-8c6c-4144-89c0-cef49f2c7a39`). On another account, copy the printed `database_id` into `database_id` in `wrangler.jsonc`. Then:

```bash
npx wrangler d1 migrations apply living-plan --remote
npx wrangler secret put BETTER_AUTH_SECRET
npx vite build
npx wrangler deploy
```

`vite build` writes the deploy config to `dist/server/wrangler.json`, and `wrangler deploy` picks it up through `.wrangler/deploy/config.json`. Running `wrangler deploy` without the build fails to resolve the TanStack Start entry.

`wrangler.jsonc` lists `BETTER_AUTH_SECRET` under `secrets.required` and has no `vars`, so a deploy never replaces a production secret with a plain value. For local workerd (`npm run host`), copy `.dev.vars.example` to `.dev.vars`. That file is ignored by git.

Migrations are `src/migrations`. `npm run host:migrate` applies them to the local workerd database.

`BETTER_AUTH_SECRET` is a long random string. Wrangler prints the `*.workers.dev` URL. When the host has a custom domain, set `PUBLIC_URL` to that origin with no path. For this deployment that is `https://plan.logspace.qzz.io`:

```bash
npx wrangler secret put PUBLIC_URL
```

Email and password sign-in works without anything else. The sign-in and sign-up pages also offer GitHub and Google. With `PUBLIC_URL` set to `https://plan.logspace.qzz.io`, Better Auth sends GitHub to `https://plan.logspace.qzz.io/api/auth/callback/github` and Google to `https://plan.logspace.qzz.io/api/auth/callback/google`. Then:

```bash
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GITHUB_CLIENT_ID
npx wrangler secret put GITHUB_CLIENT_SECRET
```

Leave Cloudflare Access off this hostname. Access can gate a separate staging hostname for your team. It is not the product login.

A signed-in email account links GitHub or Google from the Account section of Settings. Each control starts Better Auth's account linking and returns to `/settings`, which opens Settings over the dashboard. The provider is attached only when its email matches the signed-in account. A provider that is already linked stays disabled. A loopback plan does not show this section.

Run `npx wrangler d1 migrations apply living-plan --remote` again after you update the Worker. Account settings use the `user_settings` table. Published plan documents use the `plan_versions` table. Version 2.56 adds `0005_plan_changes.sql`, which numbers each change of a plan. Before it runs the app works, but every refresh reads every plan.

The Worker is also an MCP server at `/mcp` ([ADR 0044](architecture/decisions/0044-hosted-mcp-server.md)). It needs no secret or migration of its own: the `mcp_oauth_*` tables are created in D1 the first time an agent registers. Each origin describes itself, so a preview's `/.well-known/oauth-authorization-server` names the preview. Settings, then Agents, shows the server URL for the origin it is open on.

## Workers Builds

The Worker deploys from GitHub through Workers Builds (Worker → Settings → Build). Use these settings:

| Setting | Value |
|---|---|
| Production branch | `main` |
| Build command | `npx vite build` |
| Deploy command | `npx wrangler deploy` |
| Non-production branch deploy command | `npx wrangler preview` |

Workers Builds installs with the Bun version in the `packageManager` field of `package.json` (`bun@1.4.4`). Without it, the build uses the build image's default Bun, and an older image cannot read `bun.lock`. Keep that field in step with the Bun you use locally.

A pull request then gets a Worker Preview and never replaces production. Previews use the `previews` block in `wrangler.jsonc`. Nothing a Preview writes reaches production:

- **D1:** Previews use their own database, `living-plan-preview` (id `8032bdc3-3b3e-4381-9b9c-a93837d244c8`). Accounts, plan rows, settings, and saved versions there are separate from production, so sign up once on a Preview.
- **Durable Objects:** Cloudflare gives each Preview its own empty plan storage. The `previews` block declares the `PLANS` and `ACCOUNTS` bindings again because Previews do not inherit them. Without `PLANS` every plan page in a Preview fails with error 1101. Without `ACCOUNTS` open lists do not follow changes.

To check a rendered plan on a Preview, publish one to it: `live-plan account login --url <preview URL>`, then `live-plan serve <file> --cloud`. Previews share `living-plan-preview` and its rows. Each one still starts with empty plan storage, so a plan published to one Preview says "Plan not found on this host." on another.

Durable Object classes come from `migrations` in `wrangler.jsonc`. `wrangler deploy` applies them, and `wrangler versions upload` cannot. After a deploy that adds a class (`v2` in 2.57.0), Cloudflare does not roll the Worker back to a version before it. Go back with a new deploy that keeps the class.

When a change adds a migration, apply it to both databases: `npx wrangler d1 migrations apply living-plan --remote` and `npx wrangler d1 migrations apply living-plan-preview --remote`. If wrangler cannot find `living-plan-preview` by name, run the second command with `-c` pointing at a config whose top-level `d1_databases` names it, with `migrations_dir` set to `src/migrations`.

Previews inherit the production `PUBLIC_URL`. `TRUSTED_ORIGINS` lists comma-separated origin patterns (the preview host pattern and `https://*.plan.logspace.qzz.io`), so a request on a matching origin keeps that origin, and email and password sign-in stays on the preview's own origin.

GitHub and Google only know the production callbacks. A preview's GitHub or Google sign-in goes through production with Better Auth's OAuth proxy. Production exchanges the code and sends the encrypted profile back to the preview, and the preview creates the account and session in `living-plan-preview`. Production stores nothing. Previews use a different `BETTER_AUTH_SECRET`, so the proxy has its own secret. Set the same value for production and for previews:

```bash
openssl rand -base64 32   # copy the output
npx wrangler secret put OAUTH_PROXY_SECRET
npx wrangler preview secret put OAUTH_PROXY_SECRET
```

Deploy production after setting it, because production must answer the proxy callback. Without `OAUTH_PROXY_SECRET`, or without `PUBLIC_URL`, the proxy stays off and GitHub and Google sign-in only work on the production domain. Leave the providers' callback lists at the production URLs. Do not add preview URLs. If a preview reports that `BETTER_AUTH_SECRET` is not set, run `npx wrangler preview secret put BETTER_AUTH_SECRET` with a value different from production's. Workers Builds does not run D1 migrations.

`wrangler.jsonc` pins `account_id`, so the build's Worker lookup always runs in this account. When a build fails with "The name in your wrangler.json file (visual-living-plan) must match the name of your Worker" and the name is correct, the Git connection points at a Worker that no longer exists. Add the build variable `WRANGLER_LOG=debug` to see the expected and actual Worker tags. Disconnect and reconnect the repository under Settings → Build to fix it.

## Browser errors

The hosted pages can send browser errors to PostHog ([ADR 0047](architecture/decisions/0047-browser-errors-to-posthog.md)). This is off until the build has a key. Add these in Worker → Settings → Build → Build variables and secrets. They are build settings, not Worker secrets, so `wrangler secret put` does not set them:

| Name | Type | Value |
|---|---|---|
| `POSTHOG_KEY` | Variable | The project key, which starts with `phc_`. Every visitor can read it |
| `POSTHOG_REGION` | Variable | `us` or `eu`. A build with a key and no valid region fails |
| `POSTHOG_PROJECT_ID` | Variable | The project's number. Needed for source maps |
| `POSTHOG_PERSONAL_API_KEY` | Secret | A personal API key with the `error_tracking:write` scope. Needed for source maps. Never commit it |

Then run the production build again. The last two are optional: without both, errors still arrive, with minified stacks. Source maps upload only from a build of `main`, and are deleted before the deploy.

Errors from a build of `main` are marked `production`, and all others `preview`. Workers Builds sets `WORKERS_CI_BRANCH`, which decides this, so a build made by hand is marked `preview` unless you set it to `main`. To stop reporting, remove `POSTHOG_KEY` and build again.

## Notifications

The installed web app gets Web Push ([ADR 0046](architecture/decisions/0046-web-push.md)). It needs no secret, migration, or extra Cloudflare project: the Worker makes its VAPID key the first time a signed-in page opens Settings, then Notifications, and keeps it in the `push_keys` D1 table beside `push_subscriptions`. Both tables are created on first use. Production and previews have separate D1 databases, so each has its own key.

Settings, then Notifications, turns pushes on for a device and sends a test. A plan's owner then hears when the agent puts the plan up for review, replies to a comment, or addresses one, while no page has that plan open. On iPhone and iPad, push works only in the app added to the Home Screen (iOS 16.4 or later).

Do not delete the `push_keys` row: every browser subscription is tied to that key, and each person would have to turn notifications on again.

## Signed-in pages

TanStack Start serves `/dashboard`, `/progress` (a redirect to the dashboard), `/account`, `/settings` (a redirect that opens the settings modal), `/login`, `/signup`, `/plans/:id`, and `/plans/:id/history`. `/` and `/review` redirect to `/dashboard`. The Worker does not return those documents. Elysia in `src/host/app.ts` serves the account and plan APIs those pages call, including `GET /api/account`, `GET /api/account/changes`, `GET /api/account/dashboard` and `GET /api/account/progress` (both only for pages opened before 2.56), `GET /api/account/usage`, and `PUT /api/account/settings`, plus plan writes and the Durable Object. Only the account that owns a plan can open it ([ADR 0028](architecture/decisions/0028-owner-only-hosted-plans.md)). A loopback plan keeps writing the theme file beside that plan and does not ask for an account. `/local` stays that sample, with no sign-in.

When an agent publishes a plan (`serve --cloud`, `review --cloud`, or a later file upload), the host stores that markdown in D1. It keeps the latest 10 versions and drops the oldest on the 11th. **Versions** in an open dashboard row lists them. The current markdown stays readable at `/plans/<id>/document`. Loopback publish writes the same machine's `registry.sqlite`.

## Use it

```bash
live-plan account login --url https://<host>
live-plan serve path/to/work.plan.md --cloud
```

`account login` opens a browser and stores the session in `~/.config/living-plan/cloud.json`. On a VM or a cloud agent with no browser, run `live-plan account login --url https://<host> --headless`. It prints `https://<host>/cli-token`. Open that page on any device and sign in. It shows `live-plan account login --url https://<host> --token <token>`. Run that on the headless machine. The token is its own 30-day session row (`userAgent` `live-plan CLI`), minted by `POST /api/account/cli-token`, so signing out in the browser does not end it. `serve --cloud` prints the plan URL. The same `events`, `wait`, `watch`, `review`, `mode`, `execution`, `addressing`, `reply`, `address`, and `close` commands take that URL. `dashboard`, `tui`, `logs`, and `lan` stay on this machine.

New accounts are the free tier: 1 plan with an agent listening, 2 sockets. Pro is 10 plans and 4 sockets. Business is 50 and 50. A plan stays open until a person or an agent closes it. Until billing exists, set the tier in D1:

```bash
npx wrangler d1 execute living-plan --remote --command "UPDATE user SET tier = 'pro' WHERE email = 'you@example.com'"
```
