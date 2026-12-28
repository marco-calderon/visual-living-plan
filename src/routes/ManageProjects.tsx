import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '../../client/ui/button.tsx'
import { SHEET_QUERY, SheetDialog, SheetTitle } from '../../client/ui/sheetDialog.tsx'
import { NEW_PROJECT_TEXT, plansText, projectUseText, removeProjectText, renameProjectText, usedAgo } from '../dashboardFormat.ts'
import { PROJECT_NAME_LIMIT, type ProjectList } from '../planProject.ts'

const API = '/api/account/projects'

/** The list of projects, a new project, or one project to rename or remove. */
export type ProjectsView = { view: 'list' } | { view: 'new' } | { view: 'edit' | 'remove'; project: string }

/**
 * Every project, to create, rename, merge, or remove. It opens on the list or, from a section's menu,
 * on one project, and then closes when that is done. The local dashboard draws the same views in
 * src/dashboardClientScript.ts, on the same CSS.
 */
export function ManageProjects({
  start,
  onChanged,
  onCreated,
  onClose,
  finalFocus,
}: {
  start: ProjectsView
  /** The project has a new name, or none when it was removed. */
  onChanged: (project: string, name: string | null) => Promise<void>
  onCreated: (name: string) => Promise<void>
  onClose: () => void
  finalFocus: () => HTMLElement | null
}) {
  const [open, setOpen] = useState(true)
  const [at, setAt] = useState<ProjectsView>(start)
  const [list, setList] = useState<ProjectList | null>(null)
  const [unread, setUnread] = useState(false)
  const [name, setName] = useState('project' in start ? start.project : '')
  const [pending, setPending] = useState(false)
  /** The change itself is on its way. The list that is read after it does not keep the dialog open. */
  const sending = useRef(false)
  const [error, setError] = useState('')
  /** What the server said another project has: the text that was sent, and that project's name. */
  const [taken, setTaken] = useState<{ typed: string; name: string } | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const field = useRef<HTMLInputElement>(null)

  async function load() {
    setUnread(false)
    const response = await fetch(API, { credentials: 'include', signal: AbortSignal.timeout(20_000) }).catch(() => null)
    const body = response?.ok ? ((await response.json().catch(() => null)) as ProjectList | null) : null
    if (body) setList(body)
    else setUnread(true)
  }
  useEffect(() => void load(), [])

  /** The name field on a computer. On a phone that would open the keyboard over the drawer. */
  function firstFocus(): HTMLElement | null {
    if (!field.current || window.matchMedia(SHEET_QUERY).matches) return heading.current
    field.current.select()
    return field.current
  }
  const shown = useRef(at)
  useEffect(() => {
    if (shown.current === at) return
    shown.current = at
    firstFocus()?.focus()
  }, [at])

  function show(next: ProjectsView) {
    setError('')
    if (next.view === 'edit' && at.view !== 'remove') setName(next.project)
    if (next.view === 'new') setName('')
    setAt(next)
  }

  /** Leaves one project: to the list it was opened from, or out. */
  function leave() {
    if (start.view === 'list') show({ view: 'list' })
    else setOpen(false)
  }

  async function send(project: string, next: string | null, merge: boolean) {
    if (pending) return
    setPending(true)
    sending.current = true
    setError('')
    const response = await fetch(API, {
      method: 'PUT',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ project, name: next, merge }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null)
    sending.current = false
    if (response?.ok) {
      const saved = (await response.json()) as { name: string | null }
      await onChanged(project, saved.name)
      if (start.view === 'list') await load()
      setPending(false)
      leave()
      return
    }
    // A name that another project has offers the merge.
    const other = response?.status === 409 ? ((await response.json().catch(() => null)) as { name?: string } | null)?.name : undefined
    if (other && next) setTaken({ typed: next, name: other })
    else if (response?.status === 404) {
      setError('This project is not in use any more.')
      await load()
    } else if (response?.status === 400) setError('A project cannot have this name.')
    else setError(next === null ? 'Could not remove the project. Try again.' : 'Could not rename the project. Try again.')
    setPending(false)
    // The pressed button was disabled during the request, so it lost the focus.
    if (document.activeElement === document.body) heading.current?.focus()
  }

  async function create(typed: string) {
    if (pending) return
    setPending(true)
    sending.current = true
    setError('')
    const response = await fetch(API, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: typed }),
      signal: AbortSignal.timeout(20_000),
    }).catch(() => null)
    sending.current = false
    if (response?.ok) {
      const saved = (await response.json()) as { name: string }
      await onCreated(saved.name)
      await load()
      setPending(false)
      show({ view: 'list' })
      return
    }
    if (response?.status === 409) setError('This project already exists.')
    else if (response?.status === 400) setError('A project cannot have this name.')
    else setError('Could not create the project. Try again.')
    setPending(false)
    // The pressed button was disabled during the request, so it lost the focus.
    if (document.activeElement === document.body) heading.current?.focus()
  }

  let content: ReactNode
  if (at.view === 'list') {
    content = (
      <>
        <SheetTitle ref={heading} tabIndex={-1}>
          Projects
        </SheetTitle>
        {list ? (
          <>
            {list.projects.length > 0 ? (
              <div className="dash-projects" role="group" aria-label="Projects">
                {list.projects.map((project) => (
                  <button key={project.name} type="button" onClick={() => show({ view: 'edit', project: project.name })}>
                    <span>
                      <strong>{project.name}</strong>
                      <small>{projectUseText(plansText(project.plans), project.lastUsedAt === null ? '' : usedAgo(project.lastUsedAt, Date.now()))}</small>
                    </span>
                    <ChevronRight aria-hidden="true" />
                  </button>
                ))}
              </div>
            ) : (
              <p className="dash-move-note">There are no projects yet.</p>
            )}
            {list.loose > 0 && list.projects.length > 0 ? (
              <p className="dash-move-note">{list.loose === 1 ? '1 plan has no project.' : `${list.loose} plans have no project.`}</p>
            ) : null}
          </>
        ) : unread ? null : (
          <p className="dash-move-note" role="status">
            Loading projects…
          </p>
        )}
        {unread ? (
          <p className="dash-move-error" role="alert">
            Could not read the projects.
          </p>
        ) : null}
        <div className="dash-move-actions">
          {unread ? (
            <Button type="button" variant="primary" onClick={() => void load()}>
              Try again
            </Button>
          ) : null}
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            Close
          </Button>
          {list && !unread ? (
            <Button type="button" variant="primary" onClick={() => show({ view: 'new' })}>
              New project
            </Button>
          ) : null}
        </div>
      </>
    )
  } else if (at.view === 'new') {
    const typed = name.replace(/\s+/g, ' ').trim()
    content = (
      <form
        className="dash-edit-project"
        onSubmit={(event) => {
          event.preventDefault()
          if (typed) void create(typed)
          else field.current?.focus()
        }}
      >
        <SheetTitle ref={heading} tabIndex={-1}>
          New project
        </SheetTitle>
        <label htmlFor="project-dialog-name">Name</label>
        <input
          ref={field}
          id="project-dialog-name"
          type="text"
          maxLength={PROJECT_NAME_LIMIT}
          autoComplete="off"
          aria-describedby="project-dialog-note"
          value={name}
          onChange={(event) => {
            setError('')
            setName(event.target.value)
          }}
        />
        <p className="dash-move-note" id="project-dialog-note">
          {NEW_PROJECT_TEXT}
        </p>
        {error ? (
          <p className="dash-move-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="dash-move-actions">
          <Button type="button" variant="secondary" disabled={pending} onClick={() => show({ view: 'list' })}>
            Back
          </Button>
          <Button type="submit" variant="primary" disabled={pending || !typed}>
            Create
          </Button>
        </div>
      </form>
    )
  } else {
    const project = at.project
    const plans = list?.projects.find((entry) => entry.name.toLowerCase() === project.toLowerCase())?.plans ?? null
    if (at.view === 'remove') {
      content = (
        <>
          <SheetTitle ref={heading} tabIndex={-1}>
            Remove “{project}”?
          </SheetTitle>
          {removeProjectText(plans).map((line) => (
            <p className="dash-move-note" key={line}>
              {line}
            </p>
          ))}
          {error ? (
            <p className="dash-move-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="dash-move-actions">
            <Button type="button" variant="secondary" disabled={pending} onClick={() => (start.view === 'remove' ? setOpen(false) : show({ view: 'edit', project }))}>
              Cancel
            </Button>
            <Button type="button" variant="secondary" className="dash-remove" disabled={pending} onClick={() => void send(project, null, false)}>
              Remove
            </Button>
          </div>
        </>
      )
    } else {
      const typed = name.replace(/\s+/g, ' ').trim()
      const other =
        list?.projects.find((entry) => entry.name.toLowerCase() === typed.toLowerCase() && entry.name.toLowerCase() !== project.toLowerCase())?.name ??
        (taken?.typed === typed ? taken.name : null)
      const submit = (event: FormEvent) => {
        event.preventDefault()
        if (typed && typed !== project) void send(project, typed, Boolean(other))
        else field.current?.focus()
      }
      content = (
        <form className="dash-edit-project" onSubmit={submit}>
          <SheetTitle ref={heading} tabIndex={-1}>
            Edit project
          </SheetTitle>
          <p className="dash-move-plan">{plans === null ? project : `${project}, ${plansText(plans)}`}</p>
          <label htmlFor="project-dialog-name">Name</label>
          <input
            ref={field}
            id="project-dialog-name"
            type="text"
            maxLength={PROJECT_NAME_LIMIT}
            autoComplete="off"
            aria-describedby="project-dialog-note"
            value={name}
            onChange={(event) => {
              setError('')
              setName(event.target.value)
            }}
          />
          <p className="dash-move-note" id="project-dialog-note" aria-live="polite">
            {renameProjectText(project, plans, other)}
          </p>
          {error ? (
            <p className="dash-move-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="dash-move-actions">
            <button type="button" className="dash-remove-link" disabled={pending} onClick={() => show({ view: 'remove', project })}>
              Remove
            </button>
            <Button type="button" variant="secondary" disabled={pending} onClick={leave}>
              {start.view === 'list' ? 'Back' : 'Cancel'}
            </Button>
            <Button type="submit" variant="primary" disabled={pending || !typed || typed === project}>
              {other ? 'Merge' : 'Rename'}
            </Button>
          </div>
        </form>
      )
    }
  }

  return (
    <SheetDialog
      open={open}
      // It stays open during a request, so a failure has a place to show.
      onOpenChange={(next) => {
        if (next || !sending.current) setOpen(next)
      }}
      onClosed={onClose}
      className="dash-move"
      initialFocus={firstFocus}
      finalFocus={finalFocus}
    >
      {content}
    </SheetDialog>
  )
}
