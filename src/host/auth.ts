import { betterAuth } from 'better-auth'
import { bearer } from 'better-auth/plugins/bearer'
import { oAuthProxy } from 'better-auth/plugins/oauth-proxy'
import { organization } from 'better-auth/plugins/organization'
import { accountLinkingConfig } from '../accountLinking'
import type { Tier } from './access'
import { reportError } from './reportError'

export type AuthEnv = {
  DB: D1Database
  BETTER_AUTH_SECRET: string
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GITHUB_CLIENT_ID?: string
  GITHUB_CLIENT_SECRET?: string
  /** Production origin. Previews inherit it. */
  PUBLIC_URL?: string
  /** Shared by production and previews so a preview's GitHub or Google sign-in can go through production. */
  OAUTH_PROXY_SECRET?: string
}

/**
 * GitHub and Google only know the production callback. A preview, which runs on
 * another host, sends the provider round trip through production. Production
 * exchanges the code and hands the encrypted profile back. The preview then
 * creates the session in its own database. Previews use a different
 * `BETTER_AUTH_SECRET`, so the proxy needs its own shared secret.
 */
export function oAuthProxyPlugin(env: Pick<AuthEnv, 'PUBLIC_URL' | 'OAUTH_PROXY_SECRET'>) {
  if (!env.PUBLIC_URL || !env.OAUTH_PROXY_SECRET) return null
  return oAuthProxy({ productionURL: new URL(env.PUBLIC_URL).origin, secret: env.OAUTH_PROXY_SECRET })
}

/** D1 rejects Date and boolean bindings. Better Auth sends both. */
export function bindableD1(db: D1Database): D1Database {
  return new Proxy(db, {
    get(target, prop, receiver) {
      if (prop === 'prepare') {
        return (sql: string) => {
          const statement = target.prepare(sql)
          return new Proxy(statement, {
            get(statementTarget, statementProp, statementReceiver) {
              if (statementProp === 'bind') {
                return (...values: unknown[]) => statementTarget.bind(...values.map(bindValue))
              }
              const value = Reflect.get(statementTarget, statementProp, statementReceiver)
              return typeof value === 'function' ? value.bind(statementTarget) : value
            },
          })
        }
      }
      const value = Reflect.get(target, prop, receiver)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

function bindValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'boolean') return value ? 1 : 0
  return value
}

/**
 * Better Auth logs refusals, such as an untrusted origin, at error level too, and passes what failed
 * beside the message. Only a caught Error is a fault. The rest become warnings without their details.
 */
export function authLog(level: 'debug' | 'info' | 'warn' | 'error', message: unknown, ...args: unknown[]): void {
  const caught = level === 'error' ? [message, ...args].find((value) => value instanceof Error) : undefined
  if (caught) reportError('Better Auth failed', caught)
  else if (level === 'warn' || level === 'error') console.warn(`Better Auth: ${typeof message === 'string' ? message : 'error'}`)
}

export function createAuth(env: AuthEnv, baseURL: string) {
  const proxy = oAuthProxyPlugin(env)
  return betterAuth({
    database: bindableD1(env.DB),
    secret: env.BETTER_AUTH_SECRET,
    baseURL,
    trustedOrigins: [baseURL],
    // Bun test sets NODE_ENV=test, and Better Auth then skips the origin check.
    // Production already runs it. Keep the same check here.
    //
    // Each request makes its own instance, and an instance checks the schema on its first call: about
    // 150 D1 rows for each request. test/authSchema.test.ts checks the migrations instead.
    advanced: { disableOriginCheck: false, database: { validateSchema: false } },
    logger: { log: authLog },
    onAPIError: { onError: (error) => reportError('Better Auth request failed', error) },
    emailAndPassword: { enabled: true },
    account: {
      accountLinking: accountLinkingConfig({
        github: Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET),
        google: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
      }),
    },
    socialProviders: {
      ...(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
        ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
        : {}),
      ...(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET
        ? { github: { clientId: env.GITHUB_CLIENT_ID, clientSecret: env.GITHUB_CLIENT_SECRET } }
        : {}),
    },
    user: {
      additionalFields: {
        tier: { type: 'string', defaultValue: 'free', input: false },
      },
    },
    plugins: [bearer(), organization(), ...(proxy ? [proxy] : [])],
    rateLimit: { enabled: false },
  })
}

export type AuthSession = {
  user: { id: string; email: string; name?: string; tier?: Tier | string }
  session: { token: string }
}

type SessionTokenRow = {
  token: string
  id: string
  email: string
  name: string
  tier: string | null
  expiresAt: string
}

function sessionStillValid(expiresAt: string): boolean {
  const numeric = Number(expiresAt)
  const ms = Number.isFinite(numeric) && numeric > 1e11 ? numeric : Date.parse(expiresAt)
  return Number.isFinite(ms) && ms > Date.now()
}

/**
 * The CLI stores the raw session token from sign-in. Better Auth's bearer
 * plugin does not turn that token back into a session, so `getSession` only
 * sees a browser cookie. Look the token up directly.
 */
export async function sessionFromToken(db: D1Database, token: string): Promise<AuthSession | null> {
  if (!token) return null
  const row = await db
    .prepare(
      `SELECT session.token AS token, user.id AS id, user.email AS email, user.name AS name, user.tier AS tier, session.expiresAt AS expiresAt
       FROM session JOIN user ON user.id = session.userId
       WHERE session.token = ?`,
    )
    .bind(token)
    .first<SessionTokenRow>()
  if (!row?.id || !row.email || !sessionStillValid(String(row.expiresAt ?? ''))) return null
  return {
    user: { id: row.id, email: row.email, name: row.name, tier: row.tier ?? 'free' },
    session: { token: row.token },
  }
}

/** How long a token pasted into a headless terminal stays valid. */
export const CLI_SESSION_DAYS = 30

/**
 * A session row for the CLI. `sessionFromToken` reads the raw token back, so
 * the CLI never needs the signed browser cookie.
 */
export async function createCliSession(
  db: D1Database,
  userId: string,
  now = Date.now(),
): Promise<{ token: string; expiresAt: string }> {
  const token = randomHex(32)
  const created = new Date(now).toISOString()
  const expiresAt = new Date(now + CLI_SESSION_DAYS * 86_400_000).toISOString()
  await db
    .prepare(
      `INSERT INTO session (id, token, userId, expiresAt, createdAt, updatedAt, userAgent)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(randomHex(16), token, userId, expiresAt, created, created, 'live-plan CLI')
    .run()
  return { token, expiresAt }
}

function randomHex(size: number): string {
  const bytes = new Uint8Array(size)
  crypto.getRandomValues(bytes)
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
