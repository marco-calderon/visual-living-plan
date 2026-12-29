import { AlertDialog } from '@base-ui/react/alert-dialog'
import { Dialog } from '@base-ui/react/dialog'
import { Drawer } from '@base-ui/react/drawer'
import { useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import './sheetDialog.css'

/** Below this width a dialog is a drawer at the bottom of the screen. The dashboards change to their phone layout here too. */
export const SHEET_QUERY = '(max-width: 720px)'

function watchWidth(changed: () => void) {
  const query = window.matchMedia(SHEET_QUERY)
  query.addEventListener('change', changed)
  return () => query.removeEventListener('change', changed)
}

/** True while a dialog is a drawer. */
export function useSheet(): boolean {
  return useSyncExternalStore(watchWidth, () => window.matchMedia(SHEET_QUERY).matches, () => false)
}

type SheetDialogProps = {
  open: boolean
  /** Escape, a press outside, or a swipe down asks to close. Leave `open` true to refuse. */
  onOpenChange: (open: boolean) => void
  /** Called when the closing motion is over. */
  onClosed?: () => void
  /** On the window or the drawer, for the styles of its contents. */
  className?: string
  /** The classes of a window that has its own look on a computer, in place of the usual ones. */
  windowClasses?: { overlay: string; popup: string }
  /** Holds the overlay and the dialog. It sets their place over the page. */
  layerClassName?: string
  /** A question that needs an answer: an alert dialog, which a press outside does not close. */
  alert?: boolean
  popupRef?: RefObject<HTMLDivElement | null>
  initialFocus?: RefObject<HTMLElement | null> | (() => HTMLElement | null)
  finalFocus?: RefObject<HTMLElement | null> | (() => HTMLElement | null)
  children: ReactNode
}

/**
 * A dialog that is a window on a computer and a bottom drawer on a phone, which a swipe down
 * closes. Name it with a `SheetTitle` inside. Keep the state of its contents outside of it: they are
 * drawn again when the window changes shape.
 */
export function SheetDialog({
  open,
  onOpenChange,
  onClosed,
  className,
  windowClasses,
  layerClassName,
  alert = false,
  popupRef,
  initialFocus,
  finalFocus,
  children,
}: SheetDialogProps) {
  const sheet = useSheet()
  const root = {
    open,
    onOpenChange: (next: boolean) => onOpenChange(next),
    onOpenChangeComplete: (next: boolean) => {
      if (!next) onClosed?.()
    },
  }
  const popup = (shape: string) => ({ ref: popupRef, className: [shape, className].filter(Boolean).join(' '), initialFocus, finalFocus })
  // A press inside a dialog never picks a part of the plan under it.
  const layer = { className: layerClassName, 'data-plan-grab-ignore': '' }
  if (!sheet) {
    // The other parts of an alert dialog are the same as a dialog's.
    const Root = alert ? AlertDialog.Root : Dialog.Root
    return (
      <Root {...root}>
        <Dialog.Portal {...layer}>
          <Dialog.Backdrop className={windowClasses?.overlay ?? 'sheet-overlay'} />
          <Dialog.Popup {...popup(windowClasses?.popup ?? 'sheet-popup sheet-window')}>{children}</Dialog.Popup>
        </Dialog.Portal>
      </Root>
    )
  }
  return (
    <Drawer.Root {...root} disablePointerDismissal={alert}>
      <Drawer.VirtualKeyboardProvider>
        <Drawer.Portal {...layer}>
          <Drawer.Backdrop className="sheet-overlay sheet-drawer-overlay" />
          <Drawer.Viewport className="sheet-viewport">
            <Drawer.Popup {...popup('sheet-popup sheet-drawer')} {...(alert ? { role: 'alertdialog' } : {})}>
              <div className="sheet-handle" aria-hidden="true" />
              <Drawer.Content className="sheet-content">{children}</Drawer.Content>
            </Drawer.Popup>
          </Drawer.Viewport>
        </Drawer.Portal>
      </Drawer.VirtualKeyboardProvider>
    </Drawer.Root>
  )
}

/** The heading that names a `SheetDialog`. */
export function SheetTitle(props: Dialog.Title.Props) {
  // Drawer.Title is this same part.
  return <Dialog.Title {...props} />
}
