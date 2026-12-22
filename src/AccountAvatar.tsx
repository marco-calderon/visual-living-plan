import { accountColor, accountInitials } from './accountInitials'

/** The account's initials in a circle colored from its name. The control around it carries the accessible name. */
export function AccountAvatar({ label }: { label: string }) {
  return (
    <span className="account-avatar" style={{ backgroundColor: accountColor(label) }} aria-hidden="true">
      {accountInitials(label)}
    </span>
  )
}
