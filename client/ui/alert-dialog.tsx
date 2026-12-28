import { AlertDialog as AlertDialogPrimitive } from '@base-ui/react/alert-dialog'
import type { ComponentProps, ReactNode } from 'react'
import { Button, type ButtonVariant } from './button.tsx'
import { SheetDialog } from './sheetDialog.tsx'
import './alert-dialog.css'

function join(base: string, className?: string): string {
  return className ? `${base} ${className}` : base
}

const WINDOW = { overlay: 'plan-alert-overlay', popup: 'plan-alert-content' }

type AlertDialogProps = {
  open: boolean
  /** Escape or, on a phone, a swipe down asks to close. Leave `open` true to refuse. */
  onOpenChange: (open: boolean) => void
  children: ReactNode
}

/** A confirmation that the person must answer: a window on a computer, a bottom drawer on a phone. */
export function AlertDialog({ open, onOpenChange, children }: AlertDialogProps) {
  return (
    <SheetDialog alert open={open} onOpenChange={onOpenChange} className="plan-alert" windowClasses={WINDOW}>
      {children}
    </SheetDialog>
  )
}

export function AlertDialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-dialog-header" className={join('plan-alert-header', className)} {...props} />
}

export function AlertDialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div data-slot="alert-dialog-footer" className={join('plan-alert-footer', className)} {...props} />
}

export function AlertDialogTitle({ className, ...props }: AlertDialogPrimitive.Title.Props) {
  return <AlertDialogPrimitive.Title data-slot="alert-dialog-title" className={join('plan-alert-title', className)} {...props} />
}

export function AlertDialogDescription({ className, ...props }: AlertDialogPrimitive.Description.Props) {
  return (
    <AlertDialogPrimitive.Description
      data-slot="alert-dialog-description"
      className={join('plan-alert-description', className)}
      {...props}
    />
  )
}

type ActionProps = Omit<ComponentProps<typeof Button>, 'variant'> & { variant?: ButtonVariant }

/** The confirming button. It does not close the dialog by itself, so the caller can wait for the request. */
export function AlertDialogAction({ variant = 'primary', ...props }: ActionProps) {
  return <Button data-slot="alert-dialog-action" type="button" variant={variant} {...props} />
}

export function AlertDialogCancel({ variant = 'secondary', ...props }: ActionProps) {
  return (
    <AlertDialogPrimitive.Close
      data-slot="alert-dialog-cancel"
      render={<Button type="button" variant={variant} {...props} />}
    />
  )
}
