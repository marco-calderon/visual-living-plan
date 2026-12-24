type RequestContext = {
  request: Request
  body: unknown
}

/** Contexts whose body Elysia has read, or that had none. */
const bodyRead = new WeakSet<object>()

/** Elysia reads a JSON body before the route runs. Handlers need a new request with that body. */
export function rehydrateRequest(context: RequestContext): void {
  bodyRead.add(context)
  const { request, body } = context
  if (request.method === 'GET' || request.method === 'HEAD' || body == null) return
  context.request = new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

/**
 * Whether this error is Elysia failing to parse the request's JSON body. That happens before
 * `rehydrateRequest` runs, so a SyntaxError from a route, such as one over stored data, is not it.
 */
export function bodyDidNotParse(context: object, error: unknown): boolean {
  return error instanceof SyntaxError && !bodyRead.has(context)
}
