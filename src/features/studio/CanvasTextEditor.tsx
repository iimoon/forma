import * as Dialog from '@radix-ui/react-dialog';
import {useMobileEditor} from './mobile-editor';
import { useContext, useEffect, useRef, useState } from 'react';
import { CanvasContext } from './canvas-context';
import type { DecorationDefinition } from '../../domain/template/model';
import type { Box } from '../../document/model';
export function CanvasTextEditor({ element, box, close }: {
    element: Extract<DecorationDefinition, {
        kind: 'text';
    }>;
    box: Box;
    close: () => void;
}) {
    const mobile=useMobileEditor();
    const context = useContext(CanvasContext), initial = useRef(element), input = useRef<HTMLTextAreaElement>(null), [value, setValue] = useState(element.text), [error, setError] = useState('');
    const latest = useRef(context);
    useEffect(() => { latest.current = context; });
    useEffect(() => { latest.current?.gesture(true, 'text'); input.current?.focus({preventScroll:true}); input.current?.select(); return () => latest.current?.gesture(false, 'text'); }, []);
    if (!context)
        return null;
    const save = () => {
        if (context.blocked) {
            setError('Resolve the conflict before applying. Your text is retained here.');
            return;
        }
        const current = context.design.decorations.find(value => value.id === element.id);
        if (JSON.stringify(current) !== JSON.stringify(initial.current)) {
            setError('This element changed while editing. Copy your text or cancel, then review the latest version.');
            return;
        }
        if (context.command({ kind: 'put-decoration', decoration: { ...element, text: value } }, 'Edit canvas text'))
            close();
        else
            setError('This text could not be applied. It is retained here; correct the design or cancel.');
    };
    if(mobile)return <Dialog.Root open onOpenChange={open=>{if(!open)close()}}><Dialog.Portal container={document.fullscreenElement instanceof HTMLElement?document.fullscreenElement:undefined}><Dialog.Overlay className="mobile-sheet-overlay"/><Dialog.Content className="mobile-editor-sheet mobile-text-sheet" onPointerDownOutside={event=>event.preventDefault()} onEscapeKeyDown={event=>{if(event.isComposing)event.preventDefault()}}><Dialog.Title>Edit {element.name}</Dialog.Title><Dialog.Description>Apply your text to this element, or cancel to keep the original text.</Dialog.Description><textarea ref={input} aria-label="Edit text on canvas" maxLength={2000} value={value} onChange={event=>setValue(event.target.value)} onKeyDown={event=>{if(event.nativeEvent.isComposing)return;if((event.ctrlKey||event.metaKey)&&event.key==='Enter'){event.preventDefault();save()}}}/>{error&&<p role="alert">{error}</p>}<div className="action-row"><button onClick={save}>Apply</button><button onClick={close}>Cancel</button></div></Dialog.Content></Dialog.Portal></Dialog.Root>;
    const editorWidth=Math.min(200,Math.max(60,box.width)),editorHeight=Math.min(277,Math.max(45,box.height+30));
    return <foreignObject x={Math.max(0, Math.min(box.x, 210 - editorWidth))} y={Math.max(0, Math.min(box.y, 297 - editorHeight))} width={editorWidth} height={editorHeight} onPointerDown={event => event.stopPropagation()} onKeyDown={event => { event.stopPropagation(); if (event.key === 'Escape') {
        event.preventDefault();
        close();
    } if (!event.nativeEvent.isComposing && (event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        save();
    } }}>
    <div className="canvas-inline-editor" style={{ fontFamily: element.typography.fontId === 'noto-sans-latin-regular' ? "'Forma Studio Invoice',sans-serif" : element.typography.fontId, fontSize: element.typography.fontSizePt / (72 / 25.4), color: element.typography.color }}><textarea ref={input} aria-label="Edit text on canvas" value={value} maxLength={2000} style={{ font: 'inherit', color: 'inherit', textAlign: element.alignment === 'start' ? 'left' : element.alignment === 'end' ? 'right' : 'center', lineHeight: element.typography.lineHeight, minHeight: Math.min(220,Math.max(12, box.height)) }} onChange={event => setValue(event.target.value)} spellCheck onBlur={event => { if (!event.currentTarget.parentElement?.contains(event.relatedTarget))
        save(); }}/><div className="canvas-inline-actions"><button onClick={save}>Apply</button><button onClick={close}>Cancel</button></div>{error && <p role="alert">{error}</p>}</div>
  </foreignObject>;
}
