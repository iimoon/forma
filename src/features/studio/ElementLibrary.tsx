import {useTouchInput} from './mobile-editor'
import { useDraggable } from '@dnd-kit/core';
import { useContext } from 'react';
import { CanvasContext } from './canvas-context';
import { elementNames, type ElementPreset } from '../../domain/template/elements';
function Thumbnail({ preset }: {
    preset: ElementPreset;
}) {
    if (['text', 'heading', 'body', 'caption', 'watermark'].includes(preset))
        return <span className={`element-type-sample element-type-${preset}`} aria-hidden="true">{preset === 'heading' ? 'Aa' : preset === 'caption' ? 'Caption' : preset === 'watermark' ? 'DRAFT' : 'Text'}</span>;
    return <svg viewBox="0 0 64 40" aria-hidden="true">{preset === 'ellipse' || preset === 'circle' ? <ellipse cx="32" cy="20" rx={preset === 'circle' ? 15 : 25} ry="15"/> : preset === 'divider' || preset === 'dashed' ? <line x1="7" y1="20" x2="57" y2="20" strokeDasharray={preset === 'dashed' ? '5 4' : undefined}/> : <rect x={preset === 'square' ? 17 : 7} y="5" width={preset === 'square' ? 30 : 50} height="30" rx={preset === 'rounded' ? 7 : 1}/>}</svg>;
}
function LibraryItem({ preset }: {
    preset: ElementPreset;
}) {
    const context = useContext(CanvasContext), disabled = !context || context.blocked || context.design.decorations.length >= 50;
    const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: `insert:${preset}`, data: { preset }, disabled });
    return <button ref={setNodeRef} className="element-thumbnail" {...attributes} {...listeners} disabled={disabled} style={{ opacity: isDragging ? 0.4 : undefined }} aria-label={`Add ${elementNames[preset]}`} onPointerDown={event=>{if(event.pointerType!=='touch')listeners?.onPointerDown?.(event)}} onClick={() => context?.insert(preset)}><Thumbnail preset={preset}/><span>{elementNames[preset]}</span></button>;
}
export function ElementLibrary() {
    const touch=useTouchInput();
    return <section className="element-library" aria-label="Element library"><h3>Elements</h3><p className="studio-hint">{touch?'Tap an element to add it.':'Click to add, or drag onto a page.'}</p><details open><summary>Shapes</summary><div className="element-grid">{(['rectangle', 'square', 'ellipse', 'circle', 'rounded'] as const).map(preset => <LibraryItem preset={preset} key={preset}/>)}</div></details><details><summary>Text</summary><div className="element-grid">{(['heading', 'body', 'caption', 'text'] as const).map(preset => <LibraryItem key={preset} preset={preset}/>)}</div></details><details><summary>Lines & page</summary><div className="element-grid">{(['divider', 'dashed', 'background', 'watermark'] as const).map(preset => <LibraryItem key={preset} preset={preset}/>)}</div></details></section>;
}
