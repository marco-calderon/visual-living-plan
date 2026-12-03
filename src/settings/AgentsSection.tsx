import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy } from 'lucide-react'
import { useState } from 'react'
import { mcpHarnesses, type HarnessStep } from '../mcpHarnesses.ts'
import { Button } from '../../client/ui/button.tsx'

type AccountAgents = {
  url: string
  agents: Array<{ clientId: string; clientName: string; lastIssuedAt: number }>
}

async function readAgents(): Promise<AccountAgents> {
  const response = await fetch('/api/account/agents', { cache: 'no-store', credentials: 'include' })
  if (!response.ok) throw new Error(response.status === 401 ? 'Sign in to see your agents.' : 'Could not read your agents.')
  return (await response.json()) as AccountAgents
}

async function signOutAgent(clientId?: string): Promise<void> {
  const path = clientId ? `/api/account/agents/${encodeURIComponent(clientId)}` : '/api/account/agents'
  const response = await fetch(path, { method: 'DELETE', credentials: 'include' })
  if (!response.ok) throw new Error('Could not sign the agent out.')
}

function CopyLine({ code, label }: { code: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  return (
    <div className="agents-code">
      <pre>
        <code>{code}</code>
      </pre>
      <Button
        variant="ghost"
        className="agents-copy"
        aria-label={state === 'copied' ? 'Copied' : `Copy ${label}`}
        title={state === 'failed' ? 'Copy failed, select the text' : `Copy ${label}`}
        onClick={() => {
          void navigator.clipboard.writeText(code).then(
            () => setState('copied'),
            () => setState('failed'),
          )
        }}
      >
        {state === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      </Button>
    </div>
  )
}

function Steps({ steps }: { steps: HarnessStep[] }) {
  return (
    <ol className="agents-steps">
      {steps.map((step, index) => (
        <li key={index}>
          <p>{step.text}</p>
          {step.code ? <CopyLine code={step.code} label="this" /> : null}
        </li>
      ))}
    </ol>
  )
}

function lastUsed(at: number): string {
  if (!Number.isFinite(at) || at <= 0) return ''
  return new Date(at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/**
 * Connect an agent: the MCP server first, with steps for each harness and the agents signed in to
 * this account, then the command line as the other way.
 */
export function AgentsSection() {
  const queryClient = useQueryClient()
  const agents = useQuery({ queryKey: ['settings-agents'], queryFn: readAgents, retry: false })
  const signOut = useMutation({
    mutationFn: signOutAgent,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['settings-agents'] }),
  })
  const url = agents.data?.url ?? (typeof location === 'undefined' ? '/mcp' : `${location.origin}/mcp`)
  const harnesses = mcpHarnesses(url, 'cloud')
  const [picked, setPicked] = useState(harnesses[0]?.id ?? 'claude')
  const harness = harnesses.find((item) => item.id === picked) ?? harnesses[0]

  return (
    <>
      <section className="settings-group" aria-labelledby="settings-mcp" data-agents-section="">
        <h3 id="settings-mcp">
          MCP server <span className="settings-badge">Recommended</span>
        </h3>
        <p className="settings-copy">
          Add Living Plan to your agent once. It publishes plans to this account, waits for your answers, and replies to
          your comments with tool calls. The first time, it opens a page here where you choose Allow.
        </p>
        <CopyLine code={url} label="the server URL" />
        <div className="width-choices agents-harnesses" role="radiogroup" aria-label="Agent">
          {harnesses.map((item) => (
            <button
              key={item.id}
              type="button"
              className="width-choice"
              role="radio"
              aria-checked={item.id === harness?.id}
              data-harness={item.id}
              onClick={() => setPicked(item.id)}
            >
              {item.name}
            </button>
          ))}
        </div>
        {harness ? (
          <div className="agents-harness" data-harness-steps={harness.id}>
            {harness.install ? (
              <Button variant="primary" nativeButton={false} render={<a href={harness.install.href} />}>
                {harness.install.label}
              </Button>
            ) : null}
            <Steps steps={harness.steps} />
          </div>
        ) : null}
      </section>

      <section className="settings-group" aria-labelledby="settings-agents-signed-in">
        <h3 id="settings-agents-signed-in">Signed-in agents</h3>
        {agents.isPending ? (
          <p className="settings-copy">Reading your agents…</p>
        ) : agents.isError ? (
          <p className="settings-copy settings-error" role="alert">
            {agents.error.message}
          </p>
        ) : agents.data.agents.length === 0 ? (
          <p className="settings-copy">No agent is signed in yet.</p>
        ) : (
          <>
            <ul className="agents-list">
              {agents.data.agents.map((agent) => (
                <li key={agent.clientId} data-agent-client={agent.clientId}>
                  <div>
                    <p className="settings-row-title">{agent.clientName}</p>
                    <p className="settings-row-description">Last signed in {lastUsed(agent.lastIssuedAt)}</p>
                  </div>
                  <Button disabled={signOut.isPending} onClick={() => signOut.mutate(agent.clientId)}>
                    Sign out
                  </Button>
                </li>
              ))}
            </ul>
            {agents.data.agents.length > 1 ? (
              <Button disabled={signOut.isPending} onClick={() => signOut.mutate(undefined)}>
                Sign out every agent
              </Button>
            ) : null}
          </>
        )}
        {signOut.isError ? (
          <p className="settings-error" role="alert">
            {signOut.error.message}
          </p>
        ) : null}
      </section>

      <section className="settings-group" aria-labelledby="settings-cli">
        <h3 id="settings-cli">Command line</h3>
        <p className="settings-copy">
          For an agent without MCP, the <code>live-plan</code> command does the same from a terminal. Sign the terminal
          in once, then serve with <code>--cloud</code>.
        </p>
        <CopyLine code={`live-plan account login --url ${url.replace(/\/mcp$/, '')}`} label="the sign-in command" />
        <CopyLine code="live-plan serve path/to/work.plan.md --cloud" label="the serve command" />
        <p className="settings-meta">
          The live-plan skill teaches an agent the plan format and both ways in: <code>live-plan skills install</code>.
        </p>
      </section>
    </>
  )
}
