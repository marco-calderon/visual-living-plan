/**
 * Logs unexpected server errors for Cloudflare Issues, which groups what reaches `console.error`.
 *
 * Expected results are not logged: they are answers, not faults. An error message can quote what a
 * person or an agent wrote (`JSON.parse`, the plan parsers), so only messages known to come from the
 * runtime or the database are kept. The stack always is: it holds code locations, not data.
 */

/** An error whose message is the answer: bad input, a refusal, a limit. */
export class ExpectedError extends Error {}

/** The body was not JSON. The message stays the parser's, because routes answer with it. */
export class InvalidBody extends ExpectedError {}

/** Messages that name code, tables, or the platform, and never a value from a request or a plan. */
const SAFE_MESSAGES = [
  /^Cannot (?:read|set) properties of (?:undefined|null)(?: \((?:reading|setting) '[\w$]{1,60}'\))?$/,
  /^[\w$.]{1,120} is not (?:a function|defined|iterable|a constructor)$/,
  /^Maximum call stack size exceeded\.?$/,
  /^D1_ERROR: [^\n]{1,300}$/,
  /^[^\n]{1,300}: SQLITE_[A-Z_]+$/,
  /^Network connection lost\.?$/,
  /^internal error(?:; reference = \w+)?$/,
  /^Durable Object [^\n]{1,200}$/,
]

const FRAME = /^\s+at .*(?::\d+:\d+\)?|\(native\)|<anonymous>\)?)$/

function isExpected(error: unknown): boolean {
  if (error instanceof ExpectedError) return true
  // Better Auth logs the cause itself, through the logger in auth.ts, before it throws one of these.
  if (error instanceof Error && error.name === 'APIError') return true
  // PlanRoomError and Elysia's own errors (a route not found, a body that does not parse) carry their status.
  const status = (error as { status?: unknown } | null | undefined)?.status
  return typeof status === 'number' && status >= 400 && status < 500
}

/** A copy that is safe to log: the same name and stack, and the message only when it is a known one. */
export function loggableError(error: unknown): Error {
  if (!(error instanceof Error)) return new Error('A value that is not an Error was thrown')
  const name = /^\w{1,60}$/.test(error.name) ? error.name : 'Error'
  const message = SAFE_MESSAGES.some((pattern) => pattern.test(error.message)) ? error.message : '(message withheld)'
  const copy = new Error(message)
  copy.name = name
  // A stack starts with the message, which can span lines, so the frames are read after it.
  const stack = typeof error.stack === 'string' ? error.stack : ''
  const at = error.message ? stack.indexOf(error.message) : -1
  const frames = (at < 0 ? stack : stack.slice(at + error.message.length)).split('\n').filter((line) => FRAME.test(line))
  // Better Auth empties the stack of its own errors. The copy's then says where the error was caught.
  if (frames.length === 0) {
    Error.captureStackTrace(copy, reportError)
    frames.push(...(copy.stack ?? '').split('\n').filter((line) => FRAME.test(line)))
  }
  copy.stack = [`${name}: ${message}`, ...frames].join('\n')
  return copy
}

/** Write one error-level log for an unexpected error. `where` is a fixed phrase, never request data. */
export function reportError(where: string, error: unknown): void {
  if (isExpected(error)) return
  console.error(where, loggableError(error))
}
