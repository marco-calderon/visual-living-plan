import { Dialog } from '@base-ui/react/dialog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bell, Bot, Gauge, Info, Search, SlidersHorizontal, UserRound, X } from 'lucide-react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { applyAppearance } from '../appearanceDom.ts'
import { versionSectionHtml } from '../changelogParse.ts'
import { ACCENT_CHOICES } from '../host/accountSettings.ts'
import type { AccountUsage } from '../host/accountUsage.ts'
import { loadHostedRelease } from '../hostedRelease.ts'
import { LinkSocialAccounts } from '../LinkSocialAccounts.tsx'
import { AgentsSection } from './AgentsSection.tsx'
import { currentSubscription, disablePush, enablePush, isIOS, pushSupport, readPushState, sendTestPush } from '../pushClient.ts'
import { accountWithSettings, isAccountNetworkFailure } from '../offlineSync.ts'
import type { AccountPayload } from '../planFns.ts'
import { Button } from '../../client/ui/button.tsx'
import { DiffsThemePicker } from '../../client/chrome/DiffsThemePicker.tsx'
import { SheetDialog, SheetTitle } from '../../client/ui/sheetDialog.tsx'
import { Switch } from '../../client/ui/Switch.tsx'
import { currentOfflineHandle, startOfflineEngine } from '../../client/offline/engine.ts'
import {
  filterSections,
  formatBytes,
  groupSections,
  SETTINGS_SECTIONS,
  type SettingsSectionId,
} from './settingsSections.ts'
import './dialogFrame.css'
import './settingsDialog.css'

export const THEME_URL = '/api/account/settings'
const SAVED = 'Saved on this host for your account.'

const WIDTHS = [
  { id: 'default', label: 'Default' },
  { id: 'wide', label: 'Wide' },
  { id: 'full', label: 'Full' },
] as const

const ICONS: Record<SettingsSectionId, ReactNode> = {
  general: <SlidersHorizontal size={16} aria-hidden="true" />,
  agents: <Bot size={16} aria-hidden="true" />,
  notifications: <Bell size={16} aria-hidden="true" />,
  account: <UserRound size={16} aria-hidden="true" />,
  usage: <Gauge size={16} aria-hidden="true" />,
  about: <Info size={16} aria-hidden="true" />,
}

type Settings = AccountPayload['settings']
type AppearancePartial = Partial<Pick<Settings, 'accent' | 'pageWidth' | 'diffsTheme' | 'wrapCode'>>

class SignedOut extends Error {}

function isAccountPayload(value: unknown): value is AccountPayload {
  if (!value || typeof value !== 'object') return false
  const record = value as Partial<AccountPayload>
  return Boolean(record.user && typeof record.user.email === 'string' && record.settings)
}

function pendingSettings<T extends { pending?: boolean }>(row: T | undefined): T | undefined {
  return row?.pending ? row : undefined
}

/** Network first. Offline, the account kept on this device. */
async function readSettingsAccount(): Promise<AccountPayload> {
  const engine = await startOfflineEngine()
  try {
    const response = await fetch('/api/account?plans=none', { cache: 'no-store', credentials: 'include' })
    if (response.status === 401) throw new SignedOut('Sign in to change settings.')
    if (!response.ok) throw new Error('Could not read your account.')
    const account = accountWithSettings((await response.json()) as AccountPayload, pendingSettings(engine?.settings('account')))
    engine?.rememberAccount(account)
    return account
  } catch (error) {
    if (error instanceof SignedOut || !isAccountNetworkFailure(error, navigator.onLine)) throw error
    const stored = engine?.account()?.payload
    if (!isAccountPayload(stored)) throw error
    return accountWithSettings(stored, engine?.settings('account'))
  }
}

async function readUsage(): Promise<AccountUsage> {
  const response = await fetch('/api/account/usage', { cache: 'no-store', credentials: 'include' })
  if (!response.ok) throw new Error(response.status === 401 ? 'Sign in to see usage.' : 'Could not read storage usage.')
  return (await response.json()) as AccountUsage
}

async function saveHostedAppearance(partial: AppearancePartial): Promise<boolean> {
  const engine = await startOfflineEngine()
  if (engine?.available) {
    await engine.saveSettings('account', { ...partial, url: THEME_URL })
    return true
  }
  const response = await fetch(THEME_URL, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...partial, updatedAt: Date.now() }),
  })
  return response.ok
}

/** The dashboard and the owner's plans follow the account look. Someone else's plan keeps its own. */
export function pageFollowsAccount(): boolean {
  const onPlan = Boolean(document.getElementById('plan-mdx-root'))
  return !onPlan || document.body.dataset.planOwner === 'true'
}

/** The Settings frame (dialogFrame.css) is the window on a computer. */
const WINDOW = { overlay: 'settings-backdrop', popup: '' }

type SettingsDialogProps = {
  section: SettingsSectionId | undefined
  errorCode?: string
  onSelect: (section: SettingsSectionId) => void
  onClose: () => void
}

/** Account settings as a layer over the open page. The section is in the URL, so Back closes it. */
export function SettingsDialog({ section, errorCode, onSelect, onClose }: SettingsDialogProps) {
  // The server renders no dialog. A modal marks the rest of the page inert, so wait until the
  // code-split page under it has hydrated too, or React reports the added attributes as a mismatch.
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    let frame = 0
    const ready = () => {
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => setMounted(true))
      })
    }
    if (document.readyState === 'complete') ready()
    else window.addEventListener('load', ready, { once: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('load', ready)
    }
  }, [])
  // Closing goes back in the history, which takes a moment. A drawer that is still open after a swipe
  // would come up again, so it closes here first.
  const [closing, setClosing] = useState(false)
  useEffect(() => setClosing(false), [section])
  const open = mounted && Boolean(section) && !closing
  // Focus the panel, not the close button, so the first keypress does not dismiss it.
  const popup = useRef<HTMLDivElement>(null)
  // Keep the last section on screen while the dialog animates out.
  const [shown, setShown] = useState<SettingsSectionId>(section ?? 'general')
  useEffect(() => {
    if (section) setShown(section)
  }, [section])
  // Kept here, because the contents are drawn again when a phone is turned.
  const [query, setQuery] = useState('')
  useEffect(() => {
    if (!open) setQuery('')
  }, [open])

  return (
    <SheetDialog
      open={open}
      onOpenChange={(next) => {
        if (next || closing) return
        setClosing(true)
        onClose()
      }}
      popupRef={popup}
      initialFocus={popup}
      className="settings-dialog"
      layerClassName="settings-layer"
      windowClasses={WINDOW}
    >
      <header className="settings-dialog-head">
        <SheetTitle className="settings-dialog-title">Settings</SheetTitle>
        <Dialog.Close render={<Button variant="ghost" className="settings-dialog-close" aria-label="Close settings" />}>
          <X size={16} aria-hidden="true" />
        </Dialog.Close>
      </header>
      <SettingsBody section={shown} errorCode={errorCode} onSelect={onSelect} query={query} setQuery={setQuery} />
    </SheetDialog>
  )
}

function SettingsBody({
  section,
  errorCode,
  onSelect,
  query,
  setQuery,
}: {
  section: SettingsSectionId
  errorCode?: string
  onSelect: (section: SettingsSectionId) => void
  query: string
  setQuery: (query: string) => void
}) {
  const matches = filterSections(query)
  const pane = useRef<HTMLDivElement>(null)
  const account = useQuery({ queryKey: ['settings-account'], queryFn: readSettingsAccount, retry: false })
  const label = SETTINGS_SECTIONS.find((item) => item.id === section)?.label ?? 'General'

  useEffect(() => {
    pane.current?.scrollTo({ top: 0 })
  }, [section])

  return (
    <div className="settings-dialog-body">
      <nav className="settings-nav" aria-label="Settings sections">
        <label className="settings-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            placeholder="Search"
            aria-label="Search settings"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              const first = matches[0]
              if (event.key === 'Enter' && first) onSelect(first.id)
            }}
          />
        </label>
        {groupSections(matches).map((group) => (
          <div className="settings-nav-group" key={group.group}>
            <p className="settings-nav-label">{group.group}</p>
            <ul>
              {group.sections.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="settings-nav-item"
                    aria-current={item.id === section ? 'page' : undefined}
                    data-settings-section={item.id}
                    onClick={() => onSelect(item.id)}
                  >
                    {ICONS[item.id]}
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {matches.length === 0 ? <p className="settings-nav-empty">No settings match “{query}”.</p> : null}
      </nav>
      <div className="settings-pane" ref={pane} data-section={section}>
        <h2 className="settings-pane-title">{label}</h2>
        {account.isPending ? (
          <p className="settings-copy">Loading your account…</p>
        ) : account.isError ? (
          <AccountError error={account.error} />
        ) : section === 'general' ? (
          <GeneralSection account={account.data} />
        ) : section === 'agents' ? (
          <AgentsSection />
        ) : section === 'notifications' ? (
          <NotificationsSection />
        ) : section === 'account' ? (
          <AccountSection account={account.data} errorCode={errorCode} />
        ) : section === 'usage' ? (
          <UsageSection />
        ) : (
          <AboutSection />
        )}
      </div>
    </div>
  )
}

function AccountError({ error }: { error: Error }) {
  if (error instanceof SignedOut) {
    const next = `${location.pathname}${location.search}`
    return (
      <div className="settings-group">
        <p className="settings-copy">{error.message}</p>
        <Button variant="primary" nativeButton={false} render={<a href={`/login?next=${encodeURIComponent(next)}`} />}>
          Sign in
        </Button>
      </div>
    )
  }
  return (
    <p className="settings-copy settings-error" role="alert">
      {error.message}
    </p>
  )
}

function SettingsRow({
  title,
  id,
  description,
  children,
  stacked = false,
}: {
  title: string
  id?: string
  description?: ReactNode
  children?: ReactNode
  stacked?: boolean
}) {
  return (
    <div className="settings-row" data-stacked={stacked ? 'true' : undefined}>
      <div className="settings-row-copy">
        <p className="settings-row-title" id={id}>
          {title}
        </p>
        {description ? <p className="settings-row-description">{description}</p> : null}
      </div>
      {children ? <div className="settings-row-control">{children}</div> : null}
    </div>
  )
}

function GeneralSection({ account }: { account: AccountPayload }) {
  const queryClient = useQueryClient()
  const [settings, setSettings] = useState<Settings>(account.settings)
  const [picker, setPicker] = useState(account.settings.accent)
  const [error, setError] = useState('')
  const appearance = useMutation({ mutationFn: saveHostedAppearance })
  const follows = typeof document === 'undefined' ? true : pageFollowsAccount()

  useEffect(() => {
    // A change saved on this device while offline is newer than the cached account.
    let stop = () => {}
    let cancelled = false
    void startOfflineEngine().then((engine) => {
      if (cancelled || !engine?.available) return
      const paint = () =>
        setSettings((current) => {
          const row = currentOfflineHandle()?.settings('account')
          return accountWithSettings({ settings: current }, row).settings
        })
      paint()
      stop = engine.subscribe(paint)
    })
    return () => {
      cancelled = true
      stop()
    }
  }, [])

  useEffect(() => {
    if (pageFollowsAccount()) applyAppearance(settings, { notify: true })
  }, [settings.accent, settings.diffsTheme, settings.pageWidth, settings.wrapCode])

  async function save(partial: AppearancePartial) {
    if (appearance.isPending) return
    setError('')
    const ok = await appearance.mutateAsync(partial).catch(() => false)
    if (!ok) {
      setError('Could not save those settings.')
      return
    }
    const next = { ...settings, ...partial, updatedAt: Date.now() }
    setSettings(next)
    queryClient.setQueryData<AccountPayload>(['settings-account'], (current) => (current ? { ...current, settings: next } : current))
    if (partial.accent) setPicker(partial.accent)
  }

  return (
    <>
      <p className="settings-error" role="alert">
        {error}
      </p>
      {follows ? null : (
        <p className="settings-note">This plan belongs to another account and keeps its owner's look. Your changes apply to your own pages.</p>
      )}
      <DesktopAppGroup />
      <section className="settings-group" aria-labelledby="settings-appearance">
        <h3 id="settings-appearance">Appearance</h3>
        <SettingsRow
          title="Accent color"
          description="Eight presets tuned for light and dark, or a custom hex."
          stacked
        >
          <div className="theme-swatches" role="radiogroup" aria-label="Accent presets">
            {ACCENT_CHOICES.map((choice) => (
              <button
                key={choice.accent}
                type="button"
                className="theme-swatch"
                role="radio"
                style={{ '--swatch': choice.accent } as CSSProperties}
                aria-label={`${choice.label} accent`}
                aria-checked={choice.accent === settings.accent}
                title={choice.label}
                onClick={() => {
                  if (choice.accent !== settings.accent) void save({ accent: choice.accent })
                }}
              >
                {choice.label}
              </button>
            ))}
            <label className="theme-custom">
              <input
                type="color"
                value={picker}
                aria-label="Custom accent color"
                onInput={(event) => setPicker(event.currentTarget.value)}
                onChange={(event) => {
                  const accent = event.currentTarget.value
                  setPicker(accent)
                  if (accent !== settings.accent) void save({ accent })
                }}
              />
              <code>{picker}</code>
            </label>
          </div>
        </SettingsRow>
        <SettingsRow title="Page width" description="The document column on Plan, Workflow, and the dashboard.">
          <div className="width-choices" role="radiogroup" aria-label="Page width">
            {WIDTHS.map((option) => (
              <Button
                key={option.id}
                type="button"
                className="width-choice"
                role="radio"
                aria-checked={option.id === settings.pageWidth}
                onClick={() => {
                  if (option.id !== settings.pageWidth) void save({ pageWidth: option.id })
                }}
              >
                {option.label}
              </Button>
            ))}
          </div>
        </SettingsRow>
      </section>

      <section className="settings-group" aria-labelledby="settings-code">
        <h3 id="settings-code">Code</h3>
        <SettingsRow
          title="Wrap text in code"
          id="settings-wrap-label"
          description="Long lines wrap inside code blocks. Turn this off to scroll sideways."
        >
          <Switch
            checked={settings.wrapCode}
            aria-labelledby="settings-wrap-label"
            onCheckedChange={(next) => void save({ wrapCode: next })}
          />
        </SettingsRow>
        <SettingsRow
          title="Syntax theme"
          description="Colors for code blocks and diffs in each color mode. Only the chosen themes load."
          stacked
        >
          <DiffsThemePicker
            value={settings.diffsTheme}
            followRoot={false}
            onSelect={(next) => {
              if (next !== settings.diffsTheme) void save({ diffsTheme: next })
            }}
          />
        </SettingsRow>
      </section>
      <p className="settings-meta">{SAVED}</p>
    </>
  )
}

/** Shown only inside the desktop app. Each button is a link the app follows to its setup screen. */
function DesktopAppGroup() {
  return (
    <section className="settings-group desktop-only" aria-labelledby="settings-desktop">
      <h3 id="settings-desktop">Desktop app</h3>
      <SettingsRow title="Setup" description="Local or cloud, the color mode, and the look you chose at first launch.">
        <Button nativeButton={false} render={<a href="living-plan://setup" />}>
          Open setup
        </Button>
      </SettingsRow>
      <SettingsRow
        title="Agent skills"
        description="Install the live-plan skill into Claude Code, Codex, Cursor, Gemini CLI, and OpenCode."
      >
        <Button nativeButton={false} render={<a href="living-plan://setup/skills" />}>
          Install skills
        </Button>
      </SettingsRow>
      <SettingsRow title="Command line tool" description="Put live-plan on your PATH, running the copy inside the app.">
        <Button nativeButton={false} render={<a href="living-plan://setup/cli" />}>
          Install
        </Button>
      </SettingsRow>
      <SettingsRow
        title="Updates"
        description="The app installs new versions by itself and shows the download in the window. Check now to see if one is out."
      >
        <Button nativeButton={false} render={<a href="living-plan://update/check" data-check-updates="" />}>
          Check for updates
        </Button>
      </SettingsRow>
    </section>
  )
}

function AccountSection({ account, errorCode }: { account: AccountPayload; errorCode?: string }) {
  const label = account.user.name || account.user.email
  return (
    <>
      <section className="settings-group" aria-labelledby="settings-profile" data-account-section="" data-host-panel="cloud">
        <h3 id="settings-profile">Profile</h3>
        <SettingsRow title="Email">
          <span className="settings-value">{account.user.email}</span>
        </SettingsRow>
        <SettingsRow title="Name">
          <span className="settings-value">{label}</span>
        </SettingsRow>
        <SettingsRow title="Tier">
          <span className="settings-badge">{account.user.tier}</span>
        </SettingsRow>
        <SettingsRow
          title="Connect an agent"
          description={
            <>
              Agents publish plans here through the MCP server, or from a terminal with{' '}
              <code>live-plan serve path/to/work.plan.md --cloud</code>. Settings, Agents, has the steps. Loopback plans
              stay separate and do not require this account.
            </>
          }
        />
      </section>
      <LinkSocialAccounts email={account.user.email} accounts={account.accounts ?? []} errorCode={errorCode} />
    </>
  )
}

/** Web Push on this browser ([ADR 0046](../../docs/architecture/decisions/0046-web-push.md)). */
function NotificationsSection() {
  const support = typeof window === 'undefined' ? 'unsupported' : pushSupport()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const state = useQuery({
    queryKey: ['settings-push'],
    enabled: support === 'supported',
    retry: false,
    queryFn: async () => {
      const subscription = await currentSubscription()
      const server = await readPushState(subscription?.endpoint)
      return { on: Boolean(subscription && server.subscribed), permission: Notification.permission }
    },
  })
  const toggle = useMutation({
    mutationFn: async (next: boolean) => (next ? enablePush() : disablePush()),
    onMutate: () => {
      setError('')
      setMessage('')
    },
    onError: (failure) => setError(failure instanceof Error ? failure.message : 'Could not change notifications.'),
    onSettled: () => void state.refetch(),
  })
  const test = useMutation({
    mutationFn: sendTestPush,
    onMutate: () => {
      setError('')
      setMessage('')
    },
    onSuccess: (result) =>
      setMessage(result.sent > 0 ? `Sent to ${result.sent} browser${result.sent === 1 ? '' : 's'}.` : 'No browser received it. Turn notifications on again.'),
    onError: (failure) => setError(failure instanceof Error ? failure.message : 'Could not send a test notification.'),
  })

  if (support === 'needs-install') {
    return (
      <section className="settings-group">
        <p className="settings-copy">
          On {isIOS() ? 'iPhone and iPad' : 'this device'}, notifications work only in the app on the Home Screen. Tap Share, then Add to
          Home Screen, open Living Plan from there, and come back to this page.
        </p>
      </section>
    )
  }
  if (support === 'unsupported') {
    return (
      <section className="settings-group">
        <p className="settings-copy">This browser cannot receive push notifications.</p>
      </section>
    )
  }
  const on = state.data?.on ?? false
  const blocked = state.data?.permission === 'denied'
  return (
    <section className="settings-group" aria-labelledby="settings-push-label">
      <SettingsRow
        title="Notify this device"
        id="settings-push-label"
        description="Hear when an agent puts a plan up for review, replies to a comment, or addresses one, while no page has that plan open. Works with the installed app closed."
      >
        <Switch
          checked={on}
          disabled={state.isPending || toggle.isPending || (blocked && !on)}
          aria-labelledby="settings-push-label"
          onCheckedChange={(next) => toggle.mutate(next)}
        />
      </SettingsRow>
      {on ? (
        <SettingsRow title="Test" description="Send a notification to every browser on this account.">
          <Button variant="secondary" disabled={test.isPending} onClick={() => test.mutate()}>
            {test.isPending ? 'Sending…' : 'Send test'}
          </Button>
        </SettingsRow>
      ) : null}
      {blocked ? (
        <p className="settings-meta">Notifications are blocked for this site. Allow them in the browser or system settings, then turn this on.</p>
      ) : null}
      {state.isError ? (
        <p className="settings-copy settings-error" role="alert">
          {state.error.message}
        </p>
      ) : null}
      {error ? (
        <p className="settings-copy settings-error" role="alert">
          {error}
        </p>
      ) : null}
      {message ? <p className="settings-meta">{message}</p> : null}
    </section>
  )
}

function UsageSection() {
  const usage = useQuery({ queryKey: ['settings-usage'], queryFn: readUsage, retry: false })
  if (usage.isPending) return <p className="settings-copy">Reading storage…</p>
  if (usage.isError) {
    return (
      <p className="settings-copy settings-error" role="alert">
        {typeof navigator !== 'undefined' && !navigator.onLine ? 'Usage needs a connection.' : usage.error.message}
      </p>
    )
  }
  const data = usage.data
  return (
    <>
      <UsageStatCards data={data} />
      <UsageByPlan data={data} />
      <p className="settings-meta">
        Counts the published versions of each plan on the {data.tier} tier. The latest {data.versionLimit} per plan are
        kept. Comments and answers live with each plan and are not counted.
      </p>
    </>
  )
}

/** 0 to 1. Warn from 80%, full at 100%. */
function share(used: number, cap: number): number {
  return Math.min(1, used / Math.max(1, cap))
}

function meterState(value: number): 'full' | 'warn' | undefined {
  return value >= 1 ? 'full' : value >= 0.8 ? 'warn' : undefined
}

function UsageMeter({ label, used, cap }: { label: string; used: number; cap: number }) {
  const value = share(used, cap)
  return (
    <div
      className="usage-meter"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={cap}
      aria-valuenow={used}
      data-state={meterState(value)}
    >
      <span style={{ width: `${value * 100}%` }} />
    </div>
  )
}

/** Stored and Agents listening against the tier limits, with a meter each. */
function UsageStatCards({ data }: { data: AccountUsage }) {
  return (
    <div className="usage-stats">
      <div className="usage-stat">
        <p className="usage-stat-label">Stored</p>
        <p className="usage-stat-value" data-usage-bytes={data.bytes}>
          {formatBytes(data.bytes)}
          <span> of {formatBytes(data.storageCap)}</span>
        </p>
        <UsageMeter label="Storage" used={data.bytes} cap={data.storageCap} />
        {data.bytes >= data.storageCap ? (
          <p className="usage-stat-note">Full. New versions are refused until you delete plans.</p>
        ) : null}
      </div>
      <div className="usage-stat">
        <p className="usage-stat-label">Versions</p>
        <p className="usage-stat-value">{data.versions}</p>
        <p className="usage-stat-note">{data.versionLimit} kept per plan</p>
      </div>
      <div className="usage-stat">
        <p className="usage-stat-label">Agents listening</p>
        <p className="usage-stat-value">
          {data.activePlans}
          <span> of {data.activeCap}</span>
        </p>
        <UsageMeter label="Agents listening" used={data.activePlans} cap={data.activeCap} />
      </div>
    </div>
  )
}

function UsageByPlan({ data }: { data: AccountUsage }) {
  const largest = Math.max(1, ...data.byPlan.map((plan) => plan.bytes))
  return (
    <section className="settings-group" aria-labelledby="settings-usage-plans">
      <h3 id="settings-usage-plans">By plan</h3>
      {data.byPlan.length === 0 ? (
        <p className="settings-copy">No hosted plans yet.</p>
      ) : (
        <table className="usage-table">
          <thead>
            <tr>
              <th scope="col">Plan</th>
              <th scope="col">Versions</th>
              <th scope="col">Size</th>
            </tr>
          </thead>
          <tbody>
            {data.byPlan.map((plan) => (
              <tr key={plan.id}>
                <th scope="row">
                  <a href={`/plans/${encodeURIComponent(plan.id)}`}>{plan.title}</a>
                  <span className="usage-bar" aria-hidden="true">
                    <span style={{ width: `${(plan.bytes / largest) * 100}%` }} />
                  </span>
                </th>
                <td>{plan.versions}</td>
                <td>{formatBytes(plan.bytes)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function AboutSection() {
  const release = useQuery({ queryKey: ['hosted-release'], queryFn: loadHostedRelease, staleTime: Infinity })
  if (release.isPending) return <p className="settings-copy">Reading the release…</p>
  const about = release.data ?? null
  const html = about ? versionSectionHtml(about.version, about.release, 'hosted') : ''
  if (!html) return <p className="settings-copy">No release notes on this host.</p>
  // versionSectionHtml escapes every changelog line.
  return <div className="settings-version" dangerouslySetInnerHTML={{ __html: html }} />
}
