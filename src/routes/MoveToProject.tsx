import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Check } from 'lucide-react'
import { Button } from '../../client/ui/button.tsx'
import { PROJECT_NAME_LIMIT } from '../planProject.ts'

/**
 * Asks which project a plan belongs to. A tap on a project moves the plan at once, or a new name is
 * typed. The local dashboard draws the same dialog in src/dashboardParts.ts, on the same CSS.
 */
export function MoveToProject({
  title,
  current,
  projects,
  onMove,
  onClose,
}: {
  title: string
  current: string | null
  projects: string[]
  /** Empty is "No project". Resolves false when the request failed. */
  onMove: (project: string) => Promise<boolean>
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const node = dialog.current
    if (node && !node.open) node.showModal()
  }, [])

  async function move(project: string) {
    if (pending) return
    setPending(true)
    setFailed(false)
    const ok = await onMove(project).catch(() => false)
    setPending(false)
    // Closing the element first gives the focus back to the button that opened it.
    if (ok) dialog.current?.close()
    else setFailed(true)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (name.trim()) void move(name.trim())
    else field.current?.focus()
  }

  return (
    <dialog
      ref={dialog}
      className="dash-move"
      aria-labelledby="move-dialog-title"
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) event.currentTarget.close()
      }}
    >
      <h2 id="move-dialog-title">Move to project</h2>
      <p className="dash-move-plan">{title}</p>
      <div className="dash-move-list" role="group" aria-label="Projects">
        {[...projects, ''].map((project) => {
          const chosen = project.toLowerCase() === (current ?? '').toLowerCase()
          return (
            <button key={project} type="button" aria-current={chosen ? 'true' : undefined} onClick={() => void move(project)}>
              {project || 'No project'}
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
            Could not move the plan. Try again.
          </p>
        ) : null}
        <div className="dash-move-actions">
          <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            Move
          </Button>
        </div>
      </form>
    </dialog>
  )
}
