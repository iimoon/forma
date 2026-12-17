import {cameraOwnsGesture} from './canvas-gesture'
import { DndContext, PointerSensor, useSensor, useSensors, DragOverlay } from '@dnd-kit/core';
import { useContext, useState, type ReactNode } from 'react';
import { CanvasContext } from './canvas-context';
import { elementNames, type ElementPreset } from '../../domain/template/elements';
export function CanvasDragSurface({ children }: {
    children: ReactNode;
}) {
    const context = useContext(CanvasContext), [preset, setPreset] = useState<ElementPreset | null>(null);
    const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
    return <DndContext sensors={sensors} onDragStart={event => { const value = event.active.data.current?.preset as ElementPreset | undefined; if (value && value in elementNames) {
        setPreset(value);
        context?.gesture(true, 'library');
    } }} onDragCancel={() => { setPreset(null); context?.gesture(false, 'library'); }} onDragEnd={event => {
            setPreset(null);
            context?.gesture(false, 'library');
            const value = event.active.data.current?.preset as ElementPreset | undefined, svg = (event.over?.data.current?.getSvg as (() => SVGSVGElement | undefined) | undefined)?.(), pageIndex = event.over?.data.current?.pageIndex as number | undefined;
            if (!value || !(value in elementNames) || !svg || cameraOwnsGesture(svg) || pageIndex === undefined || context?.blocked)
                return;
            const source = event.activatorEvent as PointerEvent, box = svg.getBoundingClientRect(), x = (source.clientX + event.delta.x - box.x) * 210 / box.width, y = (source.clientY + event.delta.y - box.y) * 297 / box.height;
            if (x >= 0 && x < 210 && y >= 0 && y < 297)
                context?.insert(value, { x, y }, pageIndex);
        }}>{children}<DragOverlay dropAnimation={null}>{preset && <div className="element-drag-preview">{elementNames[preset]}</div>}</DragOverlay></DndContext>;
}
