import { useRef, useState, type FormEvent } from 'react'
import { Check } from 'lucide-react'
import { Button } from '../ui/button.tsx'
import { SheetDialog, SheetTitle } from '../ui/sheetDialog.tsx'
import { ProjectTile } from './ProjectTile.tsx'
import { PROJECT_NAME_LIMIT } from '../../src/planProject.ts'

/**
 * Asks which project plans belong to. A tap on a project moves them at once, or a new name is
 * typed.
 */
export function MoveToProject({
  title,
  several,
  current,
  projects,
  onMove,
  onClose,
  finalFocus,
}: {
  /** The plan's title, or how many there are. */
  title: string
  several: boolean
  /** The key of the project they are in, empty for "No project". Null when they are in several. */
  current: string | null
  projects: string[]
  /** Empty is "No project". Resolves false when the request failed. */
  onMove: (project: string) => Promise<boolean>
  onClose: () => void
  finalFocus: () => HTMLElement | null
}) {
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(true)
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function move(project: string) {
    if (pending) return
    setPending(true)
    setFailed(false)
    const ok = await onMove(project).catch(() => false)
    setPending(false)
    if (ok) setOpen(false)
    else setFailed(true)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (name.trim()) void move(name.trim())
    else field.current?.focus()
  }

  return (
    <SheetDialog
      open={open}
      onOpenChange={setOpen}
      onClosed={onClose}
      className="dash-move"
      initialFocus={() => list.current?.querySelector('button') ?? null}
      finalFocus={finalFocus}
    >
      <SheetTitle>Move to project</SheetTitle>
      <p className="dash-move-plan">{title}</p>
      <div ref={list} className="dash-move-list" role="group" aria-label="Projects">
        {[...projects, ''].map((project) => {
          const chosen = project.toLowerCase() === current
          return (
            <button key={project} type="button" aria-current={chosen ? 'true' : undefined} onClick={() => void move(project)}>
              <ProjectTile project={project} />
              <span>{project || 'No project'}</span>
              {chosen ? <Check aria-hidden="true" /> : null}
            </button>
          )
        })}
      </div>
      <form onSubmit={submit}>
        <label htmlFor="move-dialog-name">New project</label>
        <input
          ref={field}
          id="move-dialog-name"
          type="text"
          maxLength={PROJECT_NAME_LIMIT}
          autoComplete="off"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        {failed ? (
          <p className="dash-move-error" role="alert">
            {several ? 'Could not move the plans. Try again.' : 'Could not move the plan. Try again.'}
          </p>
        ) : null}
        <div className="dash-move-actions">
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={pending}>
            Move
          </Button>
        </div>
      </form>
    </SheetDialog>
  )
}
