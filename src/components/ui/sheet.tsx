import {usePortalTarget} from './use-portal-target'
import * as Dialog from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import type { ComponentProps } from 'react'
import { Button } from './button'
export const Sheet = Dialog.Root
export const SheetTrigger = Dialog.Trigger
export const SheetClose = Dialog.Close
export const SheetTitle = Dialog.Title
export const SheetDescription = Dialog.Description
export function SheetContent({ children, ...props }: ComponentProps<typeof Dialog.Content>) {
  const container=usePortalTarget()
  return <Dialog.Portal container={container}><Dialog.Overlay className="modal-overlay"/><Dialog.Content className="mobile-sheet" {...props}>
    {children}
    <Dialog.Close asChild><Button variant="ghost" size="icon" className="sheet-close" aria-label="Close navigation"><X size={20} aria-hidden="true"/></Button></Dialog.Close>
  </Dialog.Content></Dialog.Portal>
}
