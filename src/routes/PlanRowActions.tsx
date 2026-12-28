import { ArrowUpRight, FolderInput, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PlanVersionsMenuMount } from '../../client/chrome/PlanVersionsMenu.tsx'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../client/ui/alert-dialog.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from '../../client/ui/tooltip.tsx'

type PlanRowActionsProps = {
  /** The plan page. Empty for a finished plan, which has none to open. */
  openUrl?: string
  offline?: boolean
  planId?: string
  /** Named in the delete confirmation. */
  title?: string
  showVersions?: boolean
  /** Hide the plan from the dashboard. Resolves false when the request failed. Delete shows only when this is set. */
  onDelete?: () => Promise<boolean>
  /** Ask which project the plan belongs to. The button shows only when this is set. */
  onMove?: () => void
  /** True while the row closes: Tab and presses skip the buttons before they are gone. */
  inert?: boolean
}

function DeleteDialog({
  open,
  onOpenChange,
  title,
  onDelete,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  onDelete: () => Promise<boolean>
}) {
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (open) setFailed(false)
  }, [open])

  async function confirm() {
    setPending(true)
    setFailed(false)
    const ok = await onDelete().catch(() => false)
    setPending(false)
    if (ok) onOpenChange(false)
    else setFailed(true)
  }

  return (
    <AlertDialog open={open} onOpenChange={(next) => (pending ? undefined : onOpenChange(next))}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this plan?</AlertDialogTitle>
          <AlertDialogDescription>
            “{title}” will be closed and its saved versions deleted, which frees their storage. The file on your machine stays,
            and serving it again starts the plan fresh.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {failed ? (
          <p className="plan-alert-error" role="alert">
            Could not delete the plan. Try again.
          </p>
        ) : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="tertiary" className="plan-btn-destructive" disabled={pending} onClick={() => void confirm()}>
            {pending ? 'Deleting…' : 'Delete'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** An open row's actions, as icons with their names in tooltips: Open plan, Versions, and Move to project at the start, Delete alone at the other end. */
export function PlanRowActions({ openUrl, planId, title, offline, showVersions = false, onDelete, onMove, inert }: PlanRowActionsProps) {
  const [confirming, setConfirming] = useState(false)
  const versions = showVersions && planId
  if (!openUrl && !versions && !onDelete && !onMove) return null
  return (
    <div className="dash-row-actions" inert={inert}>
      {openUrl ? (
        <Tooltip>
          <TooltipTrigger render={<a className="plan-btn plan-btn-primary" href={openUrl} aria-label="Open plan" />}>
            <ArrowUpRight aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Open plan</TooltipContent>
        </Tooltip>
      ) : null}
      {versions ? (
        <PlanVersionsMenuMount planId={planId} label="Versions" triggerClassName="" iconOnly />
      ) : null}
      {onMove ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <button type="button" className="plan-btn plan-btn-secondary" aria-label="Move to project" disabled={offline} onClick={onMove} />
            }
          >
            <FolderInput aria-hidden="true" />
          </TooltipTrigger>
          <TooltipContent>Move to project</TooltipContent>
        </Tooltip>
      ) : null}
      {onDelete ? (
        <>
          <Tooltip>
            <TooltipTrigger
              render={
                <button type="button" className="dash-delete" aria-label="Delete" disabled={offline} onClick={() => setConfirming(true)} />
              }
            >
              <Trash2 aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>Delete</TooltipContent>
          </Tooltip>
          <DeleteDialog open={confirming} onOpenChange={setConfirming} title={title || 'Untitled plan'} onDelete={onDelete} />
        </>
      ) : null}
    </div>
  )
}
