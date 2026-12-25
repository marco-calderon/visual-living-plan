import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { cleanErrorEvent, cleanMessage, cleanUrl, HIDDEN_MESSAGE } from '../src/errorReportCleanup.ts'
import { MAX_REPORTS, posthogOptions, startErrorReporting, type SendError } from '../src/errorReporting.ts'
import { errorReporting, sourceMapUpload, type ErrorReporting } from '../src/errorReportingSettings.ts'

const ORIGIN = 'https://plan.example.com'
const REPORTING: ErrorReporting = { key: 'phc_test', host: 'https://us.i.posthog.com', environment: 'preview', version: '9.8.7' }

describe('error report build settings', () => {
  const production = { WORKERS_CI_BRANCH: 'main', POSTHOG_KEY: 'phc_a', POSTHOG_REGION: 'eu' }
  const upload = { POSTHOG_PERSONAL_API_KEY: 'phx_a', POSTHOG_PROJECT_ID: '12' }

  test('no key means no reporting and no upload', () => {
    assert.equal(errorReporting({}, '1.0.0'), null)
    assert.equal(errorReporting({ POSTHOG_KEY: ' ' }, '1.0.0'), null)
    assert.equal(sourceMapUpload({ WORKERS_CI_BRANCH: 'main', ...upload }), null)
  })

  test('a key reports from its region, as production only for main', () => {
    assert.deepEqual(errorReporting(production, '1.0.0'), {
      key: 'phc_a',
      host: 'https://eu.i.posthog.com',
      environment: 'production',
      version: '1.0.0',
    })
    assert.equal(errorReporting({ ...production, WORKERS_CI_BRANCH: 'claude/fix' }, '1.0.0')?.environment, 'preview')
    assert.equal(errorReporting({ POSTHOG_KEY: 'phc_a', POSTHOG_REGION: 'US' }, '1.0.0')?.environment, 'preview')
  })

  test('a key with a missing or unknown region stops the build', () => {
    assert.throws(() => errorReporting({ POSTHOG_KEY: 'phc_a' }, '1.0.0'), /POSTHOG_REGION.*missing/)
    assert.throws(() => errorReporting({ POSTHOG_KEY: 'phc_a', POSTHOG_REGION: 'europe' }, '1.0.0'), /"europe"/)
  })

  test('source maps upload only from production with both settings, and the secret stays out of the page', () => {
    assert.deepEqual(sourceMapUpload({ ...production, ...upload }), {
      personalApiKey: 'phx_a',
      projectId: '12',
      host: 'https://eu.i.posthog.com',
    })
    assert.equal(sourceMapUpload(production), null)
    assert.equal(sourceMapUpload({ ...production, POSTHOG_PERSONAL_API_KEY: 'phx_a' }), null)
    assert.equal(sourceMapUpload({ ...production, POSTHOG_PROJECT_ID: '12' }), null)
    assert.equal(sourceMapUpload({ ...production, ...upload, WORKERS_CI_BRANCH: 'claude/fix' }), null)
    assert.doesNotMatch(JSON.stringify(errorReporting({ ...production, ...upload }, '1.0.0')), /phx_a/)
  })
})

describe('error report clean-up', () => {
  test('addresses lose plan ids, queries and hashes', () => {
    assert.equal(cleanUrl(`${ORIGIN}/plans/abc12345?token=t#h`), `${ORIGIN}/plans/[id]`)
    assert.equal(cleanUrl(`${ORIGIN}/plans/abc12345/history/`), `${ORIGIN}/plans/[id]/history`)
    assert.equal(cleanUrl(`${ORIGIN}/plans/abc12345/versions/3`), `${ORIGIN}/plans/[id]/versions/[number]`)
    assert.equal(cleanUrl(`${ORIGIN}/dashboard?q=acme`), `${ORIGIN}/dashboard`)
    assert.equal(cleanUrl(`${ORIGIN}/acme-launch`), `${ORIGIN}/[other]`)
    assert.equal(cleanUrl('data:text/plain,acme'), undefined)
    assert.equal(cleanUrl(undefined), undefined)
  })

  test('messages from the browser and React keep fixed wording and none of the names in them', () => {
    const cases: Array<[string, string]> = [
      ["Cannot read properties of undefined (reading 'acme')", 'Cannot read properties of undefined'],
      ["Cannot set properties of null (setting 'acme')", 'Cannot set properties of null'],
      ['can\'t access property "acme", plan is undefined', 'Cannot read properties of undefined'],
      ["undefined is not an object (evaluating 'plan.acme')", 'Cannot read properties of undefined'],
      ['acme.launch is not a function', 'Value is not a function'],
      ['acme is not defined', 'Name is not defined'],
      ['Unexpected token \'A\', "Acme launch" is not valid JSON', 'Text is not valid JSON'],
      ['Minified React error #418; visit https://react.dev/errors/418?args[]=acme for details', 'Minified React error #418'],
      ['Failed to fetch dynamically imported module: https://plan.example.com/plans/acme', 'Failed to load a script'],
      ['Failed to fetch', 'Failed to fetch'],
      ['AbortError: signal is aborted without reason', 'The operation was aborted'],
      ['Request failed: 503', 'Request failed: 503'],
    ]
    for (const [message, wording] of cases) assert.equal(cleanMessage(message), wording)
  })

  test('any other message is removed whole', () => {
    for (const message of ['Acme launch', 'Request failed: Acme', 'Could not save ada@example.com', '', undefined, { text: 'Acme' }]) {
      assert.equal(cleanMessage(message), HIDDEN_MESSAGE)
    }
  })

  test('an unknown message keeps a known kind of error in front of it, and nothing else', () => {
    assert.equal(cleanMessage('AbortError: Promise was rejected because the browsing context is going away'), `AbortError: ${HIDDEN_MESSAGE}`)
    assert.equal(cleanMessage('NotAllowedError: Acme launch for ada@example.com'), `NotAllowedError: ${HIDDEN_MESSAGE}`)
    assert.equal(cleanMessage('AcmeError: Acme launch'), HIDDEN_MESSAGE)
    assert.equal(cleanMessage('Acme launch AbortError: tok_abc123'), HIDDEN_MESSAGE)
  })

  test('a report keeps the listed fields and drops every other one', () => {
    const chunk = '794beaba-aaf3-5add-9a3f-ab4731f1f14f'
    const secret = 'Acme-secret'
    const cleaned = cleanErrorEvent(
      {
        event: '$exception',
        uuid: 'event-1',
        $set: { email: secret },
        $set_once: { $initial_current_url: secret },
        properties: {
          token: 'phc_test',
          distinct_id: 'random',
          handled: true,
          title: secret,
          $referrer: secret,
          $raw_user_agent: secret,
          $browser: 'Chrome',
          $current_url: `${ORIGIN}/plans/${secret}?token=${secret}`,
          $exception_list: [
            {
              type: secret,
              value: secret,
              module: secret,
              mechanism: { handled: false, synthetic: false, source: secret },
              stacktrace: {
                type: 'raw',
                frames: [
                  { filename: `${ORIGIN}/assets/index-a1.js?${secret}`, function: 'load', lineno: 4, colno: 9, in_app: true, chunk_id: chunk, vars: secret },
                  { filename: `${ORIGIN}/plans/${secret}`, function: secret, lineno: 1, colno: 1 },
                  { filename: `https://other.example/assets/${secret}.js`, function: secret },
                  { filename: '<anonymous>', function: secret },
                ],
              },
            },
          ],
        },
      },
      REPORTING,
      ORIGIN,
    )
    const other = { platform: 'web:javascript', filename: '<other>', function: '?', in_app: false }
    assert.deepEqual(cleaned as unknown, {
      event: '$exception',
      uuid: 'event-1',
      properties: {
        token: 'phc_test',
        distinct_id: 'random',
        $browser: 'Chrome',
        $current_url: `${ORIGIN}/plans/[id]`,
        $exception_list: [
          {
            type: 'Error',
            value: HIDDEN_MESSAGE,
            mechanism: { handled: true, synthetic: false },
            stacktrace: {
              type: 'raw',
              frames: [
                { platform: 'web:javascript', filename: `${ORIGIN}/assets/index-a1.js`, function: 'load', in_app: true, lineno: 4, colno: 9, chunk_id: chunk },
                other,
                other,
                other,
              ],
            },
          },
        ],
        app: 'visual-living-plan',
        environment: 'preview',
        app_version: '9.8.7',
      },
    })
  })

  test('nothing but an error is sent', () => {
    const { before_send } = posthogOptions(REPORTING, ORIGIN)
    assert.equal(before_send({ event: '$pageview', properties: {} }), null)
    assert.equal(before_send({ event: '$exception', properties: {} }), null)
    assert.equal(before_send(null), null)
  })
})

describe('error listeners', () => {
  type Listener = (event: { error?: unknown; reason?: unknown }) => void

  function page() {
    const listeners = new Map<string, Listener>()
    return {
      addEventListener: (type: string, listener: Listener) => void listeners.set(type, listener),
      fire: (type: 'error' | 'unhandledrejection', event: Parameters<Listener>[0]) => listeners.get(type)?.(event),
    }
  }

  test('errors thrown before PostHog loads are sent once it has', async () => {
    const sent: Array<[unknown, boolean]> = []
    let loaded!: (send: SendError) => void
    const target = page()
    const caught = startErrorReporting(target, () => new Promise((resolve) => (loaded = resolve)))
    const [uncaught, rejected, react, late] = [new Error('1'), new Error('2'), new Error('3'), new Error('4')]
    target.fire('error', { error: uncaught })
    target.fire('unhandledrejection', { reason: rejected })
    caught(react)
    loaded((error, handled) => void sent.push([error, handled]))
    await Promise.resolve()
    await Promise.resolve()
    target.fire('error', { error: late })
    assert.deepEqual(sent, [[uncaught, false], [rejected, false], [react, true], [late, false]])
  })

  test('the same error, a page change and an event with no error are not reported', async () => {
    const sent: unknown[] = []
    const target = page()
    const caught = startErrorReporting(target, async () => (error) => void sent.push(error))
    await Promise.resolve()
    const error = new Error('once')
    caught(error)
    target.fire('error', { error })
    caught({ isNotFound: true })
    caught(new Response(null, { status: 307 }))
    target.fire('error', {})
    await Promise.resolve()
    assert.deepEqual(sent, [error])
  })

  test('a page stops reporting after the limit, and a blocked PostHog is ignored', async () => {
    let count = 0
    const caught = startErrorReporting(page(), async () => () => void (count += 1))
    for (let index = 0; index < MAX_REPORTS + 5; index += 1) caught(new Error(String(index)))
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(count, MAX_REPORTS)

    startErrorReporting(page(), () => Promise.reject(new Error('blocked')))(new Error('kept quiet'))
    await Promise.resolve()
  })
})
