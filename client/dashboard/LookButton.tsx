import { useRef, useState } from 'react'
import { lookOf, type ProjectLook, type ProjectLooks } from '../../src/projectLook.ts'
import { Button } from '../ui/button.tsx'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/Popover.tsx'
import { SheetDialog, SheetTitle, useSheet } from '../ui/sheetDialog.tsx'
import { LookPicker } from './LookPicker.tsx'
import { ProjectTile } from './ProjectTile.tsx'

/**
 * The icon in a project's section. It opens the colors and icons: a dropdown on a computer, a drawer
 * on a phone. Each choice is saved at once.
 */
export function LookButton({ project, looks, disabled, onChange }: { project: string; looks: ProjectLooks; disabled: boolean; onChange: (look: ProjectLook) => void }) {
  const [open, setOpen] = useState(false)
  const sheet = useSheet()
  const button = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const label = `Color and icon of ${project}`
  const picker = <LookPicker look={lookOf(looks, project)} onChange={onChange} />
  return (
    <>
      <Popover open={open && !sheet} onOpenChange={setOpen}>
        <PopoverTrigger ref={button} className="look-button" aria-label={label} title="Change color and icon" disabled={disabled}>
          <ProjectTile project={project} />
        </PopoverTrigger>
        <PopoverContent className="look-popover" aria-label={label} side="bottom" align="start" sideOffset={4} collisionPadding={8} positionMethod="fixed">
          {picker}
        </PopoverContent>
      </Popover>
      {sheet ? (
        <SheetDialog open={open} onOpenChange={setOpen} className="dash-move" initialFocus={heading} finalFocus={button}>
          <SheetTitle ref={heading} tabIndex={-1}>
            {project}
          </SheetTitle>
          {picker}
          <div className="dash-move-actions">
            <Button type="button" variant="primary" onClick={() => setOpen(false)}>
              Done
            </Button>
          </div>
        </SheetDialog>
      ) : null}
    </>
  )
}
