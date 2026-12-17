import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import * as Menu from '@radix-ui/react-context-menu';
import { CanvasContext } from './canvas-context';
import { copySelection, pasteSelection, parseClipboard, selectionObjects, moveSelection, alignSelection, rotateSelection, scaleSelection, type ElementClipboard } from '../../editor/selection-commands';
import type { DesignCommand } from '../../domain/template/commands';
import { AlertDialog, AlertDialogContent, AlertDialogTitle, AlertDialogDescription, AlertDialogCancel } from '../../components/ui/alert-dialog';
import { Button } from '../../components/ui/button';
import { readLocalClipboard, writeLocalClipboard } from '../../editor/local-clipboard';
export function SelectionActions({ children, templateContext = false }: {
    children: ReactNode;
    templateContext?: boolean;
}) {
    const context = useContext(CanvasContext), [message, setMessage] = useState(''), [review, setReview] = useState<ElementClipboard | null>(null), [consent, setConsent] = useState(false), [clipboard, setClipboard] = useState(readLocalClipboard);
    const [portalTarget, setPortalTarget] = useState<HTMLElement | undefined>(undefined);
    useEffect(() => { const update = () => setPortalTarget((window.document.querySelector('.canvas-viewport[data-immersive=true]') ?? window.document.fullscreenElement) as HTMLElement | null ?? undefined); const frame = requestAnimationFrame(update); window.document.addEventListener('fullscreenchange', update); window.document.addEventListener('toggle', update, true); return () => { cancelAnimationFrame(frame); window.document.removeEventListener('fullscreenchange', update); window.document.removeEventListener('toggle', update, true) } }, []);
    const invoker = useRef<HTMLElement | SVGElement | null>(null), root = useRef<HTMLDivElement>(null);
    if (!context)
        return children;
    const { design, selections, selectionPage, document, blocked } = context;
    const objects = document ? selectionObjects(design, document, selectionPage, selections) : [];
    const onlyDecor = selections.length > 0 && selections.every(key => key.startsWith('decoration:'));
    const locked = objects.some(object => object.locked), available = objects.length === selections.length && objects.length > 0;
    const run = (operation: () => void) => {
        setMessage(''); try {
            operation();
        }
            catch (error) {
                setMessage(error instanceof Error ? error.message : 'The action could not complete. Nothing was applied.');
            }
    };
    const copy = () => { setClipboard(writeLocalClipboard(copySelection(design, selections))); setMessage('Elements copied locally.'); };
    const commitPaste = (payload: ElementClipboard) => {
        const result = pasteSelection(design, payload, () => crypto.randomUUID()); if (context.command(result.command, 'Paste elements'))
            context.selectMany(result.keys, selectionPage);
    };
    const paste = (payload = clipboard) => {
        if (!payload)
            return; if (templateContext && payload.resources.some(resource => !design.resources?.some(value => value.id === resource.id))) {
                window.dispatchEvent(new Event('forma:exit-canvas-view'));
                requestAnimationFrame(() => setReview(payload));
                setConsent(false);
                return;
            } commitPaste(payload);
    };
    const duplicate = () => paste(copySelection(design, selections));
    const remove = () => {
        const commands: DesignCommand[] = [], layout = design.layout ? structuredClone(design.layout) : undefined;
        if (locked)
            throw new Error('Unlock the selection before deleting it.');
        // Detach followers at their resolved positions as part of the SAME explicit
        // delete command. No arbitrary page reassignment or dangling attachments.
        if (layout && document) {
            const removed = new Set(selections.filter(key => key.startsWith('section:')).map(key => key.slice(8)));
            for (const [id, frame] of Object.entries(layout.frames))
                if (frame.anchor.kind === 'after' && removed.has(frame.anchor.sectionId.replace(/:totals$/, ''))) {
                    const location = document.pages.flatMap(page => page.sections.map(section => ({ ...section, pageIndex: page.index }))).find(section => section.sectionId === id);
                    if (!location)
                        throw new Error('Resolve follower frames before deleting their anchor.');
                    const definition = design.sections.find(section => section.id === id)!;
                    frame.anchor = { kind: 'page', index: location.pageIndex };
                    frame.yMm = Math.max(0, location.y - definition.spacing.beforeMm);
                }
            commands.push({ kind: 'set-layout', expected: design.layout, layout });
        }
        for (const key of selections) {
            if (key.startsWith('decoration:'))
                commands.push({ kind: 'remove-decoration', id: key.slice(11) });
            else if (key.startsWith('section:') && !key.endsWith(':totals'))
                commands.push({ kind: 'remove-section', id: key.slice(8) });
            else
                throw new Error('Totals belong to the invoice table and cannot be deleted separately.');
        }
        if (context.command({ kind: 'batch', commands }, 'Delete selection'))
            context.select('none');
    };
    const lock = () => context.command({ kind: 'batch', commands: objects.flatMap(object => object.decoration ? [{ kind: 'put-decoration' as const, decoration: { ...object.decoration, locked: !locked } }] : []) }, locked ? 'Unlock selection' : 'Lock selection');
    const align = (mode: Parameters<typeof alignSelection>[2]) => context.command(alignSelection(design, objects, mode), 'Align selection');
    const item = (label: string, action: () => void, disabled = false) => <Menu.Item className="canvas-menu-item" disabled={blocked || disabled} onSelect={() => run(action)}>{label}</Menu.Item>;
    return <Menu.Root><Menu.Trigger asChild><div ref={root} tabIndex={-1} className="selection-surface" onContextMenuCapture={event => {
        if (event.target instanceof Element && event.target.closest('input,textarea,select')) {
            event.stopPropagation();
            return;
        }
        if (event.target instanceof HTMLElement || event.target instanceof SVGElement) {
            invoker.current = event.target;
            const target = event.target.closest('[data-selection]');
            const key = target?.getAttribute('data-selection');
            if (key && !selections.includes(key))
                context.select(key, false, Number(target?.getAttribute('data-page') ?? selectionPage));
        }
    }} onKeyDown={event => {
        if (event.defaultPrevented || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement || blocked)
            return;
        const mod = event.ctrlKey || event.metaKey, key = event.key.toLowerCase();
        if (event.key === 'ContextMenu' || event.shiftKey && event.key === 'F10') {
            event.preventDefault();
            const rect = (event.target as Element).getBoundingClientRect();
            (event.target as Element).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 }));
            return;
        }
        if (event.key === 'Escape' && context.tool === 'text') {
            event.preventDefault();
            context.setTool('select');
            return;
        }
        if (mod && key === 'd' && onlyDecor) {
            event.preventDefault();
            run(duplicate);
        }
        else if (mod && key === 'c' && onlyDecor)
            run(copy);
        else if (mod && key === 'v' && clipboard) {
            event.preventDefault();
            run(() => paste());
        }
        else if (mod && key === 'a') {
            event.preventDefault();
            context.selectMany(design.decorations.filter(element => element.visible).map(element => `decoration:${element.id}`), selectionPage);
        }
        else if ((event.key === 'Delete' || event.key === 'Backspace') && selections.length) {
            event.preventDefault();
            run(remove);
        }
        else if (available && !locked && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
            event.preventDefault();
            const step = event.shiftKey ? 10 : 1;
            run(() => { context.command(moveSelection(design, objects, event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0, event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0), 'Nudge selection'); });
        }
    }} onCopy={event => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || !onlyDecor)
            return; run(() => { const data = copySelection(design, selections); setClipboard(writeLocalClipboard(data)); event.clipboardData.setData('application/x-forma-elements', JSON.stringify(data)); event.clipboardData.setData('text/plain', JSON.stringify(data)); event.preventDefault(); });
    }} onPaste={event => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
            return; const text = event.clipboardData.getData('application/x-forma-elements') || event.clipboardData.getData('text/plain'); if (text) {
                event.preventDefault();
                run(() => paste(parseClipboard(text)));
            }
    }}>
        {message && <p className="studio-hint canvas-action-status" role="status">{message}</p>}
        {selections.length > 1 && <div className="canvas-context-bar" role="toolbar" aria-label="Selection actions"><span>{selections.length} selected · temporary group</span><button disabled={blocked || !onlyDecor} onClick={() => run(duplicate)}>Duplicate</button><button disabled={blocked || locked} onClick={() => run(remove)}>Delete</button><label>Align<select aria-label="Align selection" value="" disabled={blocked || !onlyDecor || locked} onChange={event => {
            if (event.target.value)
                run(() => align(event.target.value as Parameters<typeof alignSelection>[2]));
        }}><option value="">Choose…</option>{['left', 'center', 'right', 'top', 'middle', 'bottom', 'horizontal', 'vertical'].map(value => <option key={value}>{value}</option>)}</select></label><button onClick={() => context.selectMany([], selectionPage)}>Ungroup selection</button></div>}
        {children}
    </div></Menu.Trigger><Menu.Portal container={portalTarget}><Menu.Content onCloseAutoFocus={event => { event.preventDefault(); (invoker.current?.isConnected ? invoker.current : root.current)?.focus({ preventScroll: true }); }} className="canvas-menu" collisionPadding={8} aria-label="Canvas actions">
        {item('Copy · Ctrl/Cmd+C', copy, !onlyDecor)}{item('Paste · Ctrl/Cmd+V', () => paste(), !clipboard)}{item('Duplicate · Ctrl/Cmd+D', duplicate, !onlyDecor || locked)}
        <Menu.Separator className="canvas-menu-separator" />{item(locked ? 'Unlock selection' : 'Lock selection', () => { lock(); }, !onlyDecor)}
        {item('Select all decorations', () => context.selectMany(design.decorations.filter(element => element.visible).map(element => `decoration:${element.id}`), selectionPage))}
        {item('Ungroup selection', () => context.selectMany([], selectionPage), selections.length < 2)}
        {item('Delete · Delete/Backspace', remove, !selections.length || locked)}
        <Menu.Separator className="canvas-menu-separator" />{item('Rotate clockwise 15 degrees', () => { context.command(rotateSelection(objects, 15), 'Rotate selection'); }, !onlyDecor || locked)}{item('Rotate counterclockwise 15 degrees', () => { context.command(rotateSelection(objects, -15), 'Rotate selection'); }, !onlyDecor || locked)}{item('Enlarge 10%', () => { context.command(scaleSelection(objects, 1.1), 'Resize selection'); }, !onlyDecor || locked)}{item('Reduce 10%', () => { context.command(scaleSelection(objects, 1 / 1.1), 'Resize selection'); }, !onlyDecor || locked)}<Menu.Separator className="canvas-menu-separator" />{(['left', 'center', 'right', 'top', 'middle', 'bottom', 'horizontal', 'vertical'] as const).map(mode => <Menu.Item key={mode} className="canvas-menu-item" disabled={blocked || !onlyDecor || locked || selections.length < 2} onSelect={() => run(() => align(mode))}>{mode === 'horizontal' || mode === 'vertical' ? 'Distribute' : 'Align'} {mode}</Menu.Item>)}
    </Menu.Content></Menu.Portal><AlertDialog open={!!review} onOpenChange={open => {
        if (!open)
            setReview(null);
    }}><AlertDialogContent><AlertDialogTitle>Include branding and visual signatures?</AlertDialogTitle><AlertDialogDescription>These local images will be included in this reusable template, including hidden references. Invoice content is not copied.</AlertDialogDescription><ul>{review?.resources.map(resource => <li key={resource.id}>{resource.name} · {resource.purpose}</li>)}</ul><label className="studio-check"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />I consent to including these resources in a reusable template</label><div className="action-row"><AlertDialogCancel asChild><Button variant="outline">Cancel</Button></AlertDialogCancel><Button disabled={!consent || blocked} onClick={() => {
        if (review && consent) {
            run(() => commitPaste(review));
            setReview(null);
        }
    }}>Include and paste</Button></div></AlertDialogContent></AlertDialog></Menu.Root>;
}
