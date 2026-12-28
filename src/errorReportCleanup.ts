/**
 * What an error report may carry off the page.
 *
 * A plan is private, and its text can turn up anywhere in an error: a message quotes the source that
 * failed to parse, a stack names the page's URL, and a plan's own code can throw any string. So a
 * report is rebuilt from the few fields listed here, and no message is passed through. A message
 * the browser or React writes is replaced by its fixed wording without the names in it. Any other becomes
 * `HIDDEN_MESSAGE`; the stack still says where it was thrown. A DOMException often has no stack, so its
 * kind, such as AbortError, stays in front of `HIDDEN_MESSAGE`.
 */
import type { ErrorReporting } from './errorReportingSettings'

export const APP_NAME = 'visual-living-plan'

export const HIDDEN_MESSAGE = 'Message removed'

type Fields = Record<string, unknown>

export type ErrorEvent = { event: string; properties: Fields }

/** PostHog's own fields that say nothing about the plan or the person. */
const KEPT_PROPERTIES = [
  'token',
  'distinct_id',
  '$lib',
  '$lib_version',
  '$browser',
  '$browser_version',
  '$os',
  '$os_version',
  '$device_type',
  '$insert_id',
  '$time',
  '$process_person_profile',
  '$exception_level',
  '$release_id',
]

const ERROR_TYPES = new Set([
  'Error',
  'AggregateError',
  'EvalError',
  'RangeError',
  'ReferenceError',
  'SyntaxError',
  'TypeError',
  'URIError',
  'DOMException',
  'AbortError',
  'ConstraintError',
  'DataCloneError',
  'HierarchyRequestError',
  'InvalidCharacterError',
  'InvalidStateError',
  'NetworkError',
  'NotAllowedError',
  'NotFoundError',
  'NotReadableError',
  'NotSupportedError',
  'OperationError',
  'QuotaExceededError',
  'SecurityError',
  'TimeoutError',
  'UnknownError',
  'NonRetriableError',
  'UnhandledRejection',
])

/** Each result is fixed wording. The only thing carried over is a number or `undefined`/`null`. */
const KNOWN_MESSAGES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^Minified React error #(\d{1,4});/, 'Minified React error #$1'],
  [/^Request failed: (\d{3})$/, 'Request failed: $1'],
  [/^Request failed$/, 'Request failed'],
  [/^Cannot (read|set) properties of (undefined|null)\b/, 'Cannot $1 properties of $2'],
  [/^can't access property .* (undefined|null)$/s, 'Cannot read properties of $1'],
  [/^(undefined|null) is not an object\b/, 'Cannot read properties of $1'],
  [/ is not a function\b/, 'Value is not a function'],
  [/ is not a constructor\b/, 'Value is not a constructor'],
  [/ is not iterable\b/, 'Value is not iterable'],
  [/ is not defined$/, 'Name is not defined'],
  [/^Cannot access .* before initialization$/s, 'Cannot access a name before initialization'],
  [/^Assignment to constant variable/, 'Assignment to constant variable'],
  [/^(?:Maximum call stack size exceeded|too much recursion)/, 'Maximum call stack size exceeded'],
  [/^Invalid array length/, 'Invalid array length'],
  [/^Invalid time value/, 'Invalid time value'],
  [/^Converting circular structure to JSON/, 'Converting circular structure to JSON'],
  [/^Unexpected end of JSON input/, 'Unexpected end of JSON input'],
  [/ is not valid JSON$/, 'Text is not valid JSON'],
  [/^Failed to fetch dynamically imported module/, 'Failed to load a script'],
  [/^error loading dynamically imported module/, 'Failed to load a script'],
  [/^Importing a module script failed/, 'Failed to load a script'],
  [/^(?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?)$/, 'Failed to fetch'],
  [/^(?:signal is aborted without reason|The operation was aborted|The user aborted a request)/, 'The operation was aborted'],
  [/^Failed to execute '\w+' on '\w+'/, 'A browser method failed'],
]

const APP_PATHS = new Set([
  '/',
  '/login',
  '/signup',
  '/local',
  '/sample',
  '/review',
  '/dashboard',
  '/progress',
  '/account',
  '/cli-token',
  '/settings',
])

function record(value: unknown): Fields {
  return value && typeof value === 'object' ? (value as Fields) : {}
}

function parseUrl(value: unknown): URL | null {
  if (typeof value !== 'string') return null
  try {
    return new URL(value)
  } catch {
    return null
  }
}

/** The page an address belongs to, with the plan id, query and hash taken out. */
export function cleanUrl(value: unknown): string | undefined {
  const url = parseUrl(value)
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) return undefined
  const path = url.pathname.replace(/\/+$/, '') || '/'
  if (APP_PATHS.has(path)) return url.origin + path
  const plan = /^\/plans\/[^/]+(\/history|\/versions\/[^/]+)?$/.exec(path)
  if (!plan) return `${url.origin}/[other]`
  const page = plan[1]?.startsWith('/versions/') ? '/versions/[number]' : (plan[1] ?? '')
  return `${url.origin}/plans/[id]${page}`
}

export function cleanMessage(value: unknown): string {
  if (typeof value !== 'string') return HIDDEN_MESSAGE
  // PostHog writes a DOMException as "AbortError: message".
  const prefix = /^(\w+): /.exec(value)
  const kind = prefix?.[1] && ERROR_TYPES.has(prefix[1]) ? prefix[1] : ''
  const text = kind ? value.slice(kind.length + 2) : value
  for (const [pattern, wording] of KNOWN_MESSAGES) {
    const match = pattern.exec(text)
    if (match) return wording.replace(/\$(\d)/g, (_, group: string) => match[Number(group)] ?? '')
  }
  return kind ? `${kind}: ${HIDDEN_MESSAGE}` : HIDDEN_MESSAGE
}

/** A frame in this build's own files keeps its place in the file. Any other, such as a plan's own code, keeps none of its text. */
function cleanFrame(value: unknown, origin: string): Fields {
  const frame = record(value)
  const url = parseUrl(frame.filename)
  const own = url?.origin === origin && /^\/assets\/[\w.-]+\.js$/.test(url.pathname)
  if (!url || !own) return { platform: 'web:javascript', filename: '<other>', function: '?', in_app: false }
  const kept: Fields = {
    platform: 'web:javascript',
    filename: url.origin + url.pathname,
    function: typeof frame.function === 'string' && /^[\w$.<> ]{1,80}$/.test(frame.function) ? frame.function : '?',
    in_app: frame.in_app !== false,
  }
  if (typeof frame.lineno === 'number') kept.lineno = frame.lineno
  if (typeof frame.colno === 'number') kept.colno = frame.colno
  if (typeof frame.chunk_id === 'string' && /^[\da-f-]{36}$/i.test(frame.chunk_id)) kept.chunk_id = frame.chunk_id
  return kept
}

function cleanException(value: unknown, origin: string, handled: boolean): Fields {
  const exception = record(value)
  const frames = record(exception.stacktrace).frames
  return {
    type: typeof exception.type === 'string' && ERROR_TYPES.has(exception.type) ? exception.type : 'Error',
    value: cleanMessage(exception.value),
    mechanism: { handled, synthetic: record(exception.mechanism).synthetic === true },
    ...(Array.isArray(frames) ? { stacktrace: { type: 'raw', frames: frames.map((frame) => cleanFrame(frame, origin)) } } : {}),
  }
}

/** The report PostHog may send, or null for anything that is not an error. */
export function cleanErrorEvent<Event extends ErrorEvent>(event: Event | null, reporting: ErrorReporting, origin: string): Event | null {
  if (event?.event !== '$exception') return null
  const from = event.properties
  const list = from.$exception_list
  if (!Array.isArray(list) || list.length === 0) return null
  const properties: Fields = {}
  for (const name of KEPT_PROPERTIES) if (from[name] !== undefined) properties[name] = from[name]
  properties.$current_url = cleanUrl(from.$current_url)
  properties.$exception_list = list.map((exception) => cleanException(exception, origin, from.handled === true))
  properties.app = APP_NAME
  properties.environment = reporting.environment
  properties.app_version = reporting.version
  const { $set: _set, $set_once: _setOnce, ...rest } = event as Event & { $set?: unknown; $set_once?: unknown }
  return { ...rest, properties } as unknown as Event
}
