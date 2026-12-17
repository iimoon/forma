import * as Primitive from '@radix-ui/react-alert-dialog'
import type { ComponentProps } from 'react'
import { cn } from '../../lib/utils'
import {usePortalTarget} from './use-portal-target'
export const AlertDialog = Primitive.Root
export const AlertDialogTrigger = Primitive.Trigger
export const AlertDialogAction = Primitive.Action
export const AlertDialogCancel = Primitive.Cancel
export function AlertDialogTitle({ className, ...props }: ComponentProps<typeof Primitive.Title>) {
  return <Primitive.Title className={cn('alert-title', className)} {...props}/>
}
export function AlertDialogDescription({ className, ...props }: ComponentProps<typeof Primitive.Description>) {
  return <Primitive.Description className={cn('alert-description', className)} {...props}/>
}
export function AlertDialogContent({ children, className, onOpenAutoFocus, ...props }: ComponentProps<typeof Primitive.Content>) {
  const container=usePortalTarget()
  return <Primitive.Portal container={container}><Primitive.Overlay className="modal-overlay"/><Primitive.Content className={cn('alert-surface', className)} {...props} onOpenAutoFocus={event => {
    onOpenAutoFocus?.(event)
    const content = event.target
    // At short heights/zoom, focusing Cancel would scroll past the heading.
    // Start at the labelled dialog; Tab still reaches the ordinary safe action.
    if (!event.defaultPrevented && content instanceof HTMLElement && content.scrollHeight > content.clientHeight) {
      event.preventDefault(); content.focus({ preventScroll: true }); content.scrollTop = 0
    }
  }}>{children}</Primitive.Content></Primitive.Portal>
}
