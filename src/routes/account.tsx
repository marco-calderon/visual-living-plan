import { createFileRoute, redirect } from '@tanstack/react-router'
import { HostBar } from '../HostBar.tsx'
import { loadAccount } from '../planFns.ts'

export const Route = createFileRoute('/account')({
  loader: async () => {
    const result = await loadAccount()
    if (!result.ok) {
      throw redirect({ to: '/login', search: { next: '/account' } })
    }
    return result.account
  },
  component: AccountPage,
})

function AccountPage() {
  const account = Route.useLoaderData()
  const label = account.user.name || account.user.email
  return (
    <>
      <HostBar title="Account" label={label} />
      <main className="host-page">
        <section className="card">
          <h1>Account</h1>
          <p>Signed in as {account.user.email}.</p>
          <p className="meta">
            Name <strong>{label}</strong>
          </p>
          <p className="meta">
            Tier <strong>{account.user.tier}</strong>
          </p>
          <p>
            Agents publish plans here through the MCP server. Its address and steps are on the dashboard, under Settings,
            then Agents. Plans on your own computer stay separate and do not require this account.
          </p>
          <p>
            <a href="/dashboard">Dashboard</a>
          </p>
        </section>
      </main>
    </>
  )
}
