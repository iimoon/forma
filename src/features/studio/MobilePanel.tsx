import * as Dialog from '@radix-ui/react-dialog'
import { useRef, useState, type ReactNode } from 'react'
import { Maximize2, Minimize2, X } from 'lucide-react'

export function MobilePanel({ mobile, open, title, pending, close, children }: {
  mobile: boolean; open: boolean; title: string; pending: boolean; close: () => void; children: ReactNode
}) {
  const [expanded, setExpanded] = useState(false)
  const invoker = useRef<HTMLButtonElement>(null)
  const header = <div className="mobile-panel-heading"><h2>{title}</h2><div className="mobile-panel-controls"><button ref={invoker} disabled={pending} aria-label={expanded ? 'Reduce panel' : 'Expand panel'} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 size={18} /> : <Maximize2 size={18} />}</button><button disabled={pending} aria-label={`Close ${title}`} onClick={() => { setExpanded(false); close() }}><X size={18} /></button></div></div>
  return <Dialog.Root open={expanded && open} onOpenChange={value => { if (!pending) setExpanded(value) }}>
    {expanded && open ? <Dialog.Portal container={document.fullscreenElement instanceof HTMLElement ? document.fullscreenElement : undefined}><Dialog.Overlay className="mobile-sheet-overlay" /><Dialog.Content className="mobile-editor-sheet" onOpenAutoFocus={event => { event.preventDefault(); requestAnimationFrame(() => invoker.current?.focus({ preventScroll: true })) }} onCloseAutoFocus={event => { event.preventDefault(); invoker.current?.focus({ preventScroll: true }) }} onEscapeKeyDown={event => { if (pending) event.preventDefault() }} onPointerDownOutside={event => { if (pending) event.preventDefault() }}><Dialog.Title className="sr-only">{title}</Dialog.Title><Dialog.Description className="sr-only">Choose elements or edit design properties. Correct unapplied values before closing.</Dialog.Description>{header}<div className="mobile-panel-body">{children}</div></Dialog.Content></Dialog.Portal> : <div className="mobile-panel-slot" data-mobile={mobile} data-open={open}>{header}<div className="mobile-panel-body">{children}</div></div>}
  </Dialog.Root>
}
