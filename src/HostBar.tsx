import { useLayoutEffect, type ReactNode } from 'react'
import { Button } from '../client/ui/button.tsx'
import { AccountAvatar } from './AccountAvatar.tsx'
import './hostToolbar.css'

type HostWindow = Window & { __LIVE_PLAN_THEME_URL__?: string }

type HostBarProps = {
  title: string
  label: string
  logoHref?: string
  themeUrl?: string
  /** The page's own controls, before the account menu. */
  actions?: ReactNode
}

/** Title bar for account pages. The profile control is the account menu, which also carries the desktop app's Local and Cloud switch. */
export function HostBar({ title, label, logoHref = '/dashboard', themeUrl, actions }: HostBarProps) {
  useLayoutEffect(() => {
    if (themeUrl) (window as HostWindow).__LIVE_PLAN_THEME_URL__ = themeUrl
    void import('../client/chrome/mountChrome.tsx')
  }, [themeUrl])

  return (
    <header className="titlebar">
      <a className="logo-btn" href={logoHref} aria-label="Living Plan">
        <img className="titlebar-logo" src="/favicon.png" alt="" width={29} height={29} />
      </a>
      <h1 className="brand">{title}</h1>
      <div className="chrome-tools">
        <p className="offline-state" data-offline-state="" hidden />
        {actions}
        <div className="account-menu" data-account-menu="" data-label={label} data-host="cloud">
          <Button type="button" variant="secondary" className="titlebar-user titlebar-avatar" aria-label="Account menu" title={label} aria-haspopup="menu" aria-expanded="false">
            <AccountAvatar label={label} />
          </Button>
        </div>
      </div>
    </header>
  )
}
