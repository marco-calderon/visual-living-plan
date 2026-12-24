/**
 * What the hosted build needs to report browser errors, read from its build settings.
 * `vite.config.ts` calls this, so nothing here reaches the browser except `ErrorReporting`.
 */

export type ErrorReporting = {
  /** The PostHog project key. It can only send events, and every visitor can read it. */
  key: string
  host: string
  environment: 'production' | 'preview'
  version: string
}

export type SourceMapUpload = {
  /** Secret. Used by the build only. */
  personalApiKey: string
  projectId: string
  host: string
}

type BuildEnv = Record<string, string | undefined>

const REGION_HOST: Record<string, string> = {
  us: 'https://us.i.posthog.com',
  eu: 'https://eu.i.posthog.com',
}

function setting(env: BuildEnv, name: string): string {
  return env[name]?.trim() ?? ''
}

function regionHost(env: BuildEnv): string {
  const region = setting(env, 'POSTHOG_REGION').toLowerCase()
  const host = REGION_HOST[region]
  // The wrong region accepts the request and drops the errors, so a missing or misspelled one stops the build.
  if (!host) throw new Error(`POSTHOG_REGION must be "us" or "eu" when POSTHOG_KEY is set. It is ${region ? `"${region}"` : 'missing'}.`)
  return host
}

function isProduction(env: BuildEnv): boolean {
  return setting(env, 'WORKERS_CI_BRANCH') === 'main'
}

/** Null when no key is set. The page then has no PostHog code at all. */
export function errorReporting(env: BuildEnv, version: string): ErrorReporting | null {
  const key = setting(env, 'POSTHOG_KEY')
  if (!key) return null
  return { key, host: regionHost(env), environment: isProduction(env) ? 'production' : 'preview', version }
}

/** Null unless this is the production build and both upload settings are there. */
export function sourceMapUpload(env: BuildEnv): SourceMapUpload | null {
  const personalApiKey = setting(env, 'POSTHOG_PERSONAL_API_KEY')
  const projectId = setting(env, 'POSTHOG_PROJECT_ID')
  if (!setting(env, 'POSTHOG_KEY') || !personalApiKey || !projectId || !isProduction(env)) return null
  return { personalApiKey, projectId, host: regionHost(env) }
}
