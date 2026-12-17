import { traceInteraction } from '../../services/interaction-trace'
import { useCanvasUnit, useTouchInput } from './mobile-editor'
import { cameraOwnsGesture, useCanvasGestureCancel } from './canvas-gesture'
import { useCallback, useContext, useEffect, useRef, useState, type PointerEvent } from 'react';
import type { ResolvedDocument, ResolvedPage, SectionFragment } from '../../document/model';
import { SvgPrimitive, type TransientSection } from '../../components/ResolvedPageSvg';
import { CanvasContext } from './canvas-context';
import { snapBox } from '../../editor/design-geometry';
import type { DesignSnapshotV2 } from '../../domain/template/model';
export type StructuredProjection = TransientSection & {
    page: ResolvedPage;
    layoutKey: string;
};
export function StructuredBlock({ section, page, document, pending, project }: {
    section: SectionFragment;
    page: ResolvedPage;
    document: ResolvedDocument;
    pending: boolean;
    project: (value: StructuredProjection | null) => void;
}) {
    const root = useRef<SVGGElement>(null);
    const getRoot = useCallback(() => root.current, []);
    const touch = useTouchInput(), unit = useCanvasUnit(getRoot);
    const context = useContext(CanvasContext), latest = useRef(context);
    useEffect(() => { latest.current = context; }, [context]);
    const active = useRef<{
        pointerId?: number;
        layout: NonNullable<DesignSnapshotV2['layout']>;
        x: number;
        y: number;
        dx: number;
        dy: number;
        scale: number;
        resize: boolean;
        key: string;
    } | null>(null);
    const [preview, setPreview] = useState<{
        dx: number;
        dy: number;
        width: number;
        page: ResolvedPage;
        guides?: {
            axis: 'x' | 'y';
            position: number;
        }[];
    } | null>(null);
    const layout = context?.design.layout, selected = context?.selection === `section:${section.sectionId}`, isTotals = section.sectionId.endsWith(':totals');
    const disabled = context?.blocked || pending || layout?.mode !== 'freeform';
    const sources = page.primitives.filter(p => !p.decoration && document.structuredOwners?.[p.id] === section.sectionId);
    const cancel = () => {
        if (active.current) {
            traceInteraction('cancel', { adapter: 'frame', pointerId: active.current.pointerId }); active.current = null;
            setPreview(null);
            project(null);
            latest.current?.gesture(false, 'frame');
        }
    };
    const cancelRef = useRef(cancel);
    useEffect(() => { cancelRef.current = cancel; });
    useCanvasGestureCancel(getRoot, () => cancelRef.current());
    const layoutKey = JSON.stringify(layout);
    useEffect(() => {
        if (active.current && (context?.blocked || active.current.key !== layoutKey))
            cancelRef.current();
    }, [layoutKey, context?.blocked]);
    useEffect(() => { const blur = () => cancelRef.current(); window.addEventListener('blur', blur); return () => { window.removeEventListener('blur', blur); cancelRef.current(); }; }, []);
    const publish = (position: {
        dx: number;
        dy: number;
        width: number;
        guides?: {
            axis: 'x' | 'y';
            position: number;
        }[];
    }, layoutKey: string) => { traceInteraction('projection', { adapter: 'frame', dx: position.dx, dy: position.dy, width: position.width }); setPreview({ ...position, page }); project({ id: section.sectionId, page, layoutKey, primitiveIds: sources.map(p => p.id), content: <g data-structured-projection={section.sectionId} transform={`translate(${position.dx} ${position.dy})`}>{sources.map(p => <SvgPrimitive key={p.id} p={p} />)}</g> }); };
    const begin = (event: PointerEvent<SVGRectElement>, resize = false) => {
        if (cameraOwnsGesture(root.current) || disabled || !layout || event.button !== 0)
            return;
        event.stopPropagation();
        event.currentTarget.focus({ preventScroll: true });
        context!.select(`section:${section.sectionId}`, event.shiftKey, page.index);
        if (event.shiftKey || context!.selections.length > 1 || (event.pointerType === 'touch' && (!selected || (!resize && context?.touchMode !== 'move'))))
            return;
        traceInteraction('start', { adapter: 'frame', pointerId: event.pointerId, x: event.clientX, y: event.clientY }); context!.gesture(true, 'frame');
        active.current = { pointerId: event.pointerId, layout, x: event.clientX, y: event.clientY, dx: 0, dy: 0, scale: 210 / (event.currentTarget.ownerSVGElement?.getBoundingClientRect().width ?? 210), resize, key: JSON.stringify(layout) };
        event.currentTarget.setPointerCapture(event.pointerId);
    };
    const update = (dx: number, dy: number, alt = false) => {
        const gesture = active.current;
        if (!gesture)
            return;
        let guides: {
            axis: 'x' | 'y';
            position: number;
        }[] = [];
        if (!alt && context?.settings.snapping) {
            const box = { ...section, x: section.x + (gesture.resize ? 0 : dx), y: section.y + (gesture.resize ? 0 : dy), width: section.width + (gesture.resize ? dx : 0) };
            const targets = [...(page.printableBox ? [page.printableBox] : []), ...page.sections.filter(value => value.sectionId !== section.sectionId), ...context.settings.guides.map(guide => ({ x: guide.axis === 'x' ? guide.mm : 0, y: guide.axis === 'y' ? guide.mm : 0, width: guide.axis === 'y' ? 210 : 0, height: guide.axis === 'x' ? 297 : 0 }))];
            if (context.settings.grid)
                targets.push({ x: Math.round(box.x / context.settings.gridMm) * context.settings.gridMm, y: Math.round(box.y / context.settings.gridMm) * context.settings.gridMm, width: 0, height: 0 });
            const result = snapBox(box, targets, 7 * gesture.scale, gesture.resize);
            guides = result.guides;
            const snapped = result.box;
            dx = gesture.resize ? snapped.width - section.width : snapped.x - section.x;
            dy = gesture.resize ? 0 : snapped.y - section.y;
        }
        dx = Math.round(dx * 1000) / 1000;
        dy = Math.round(dy * 1000) / 1000;
        gesture.dx = dx;
        gesture.dy = dy;
        const position = { guides, dx: gesture.resize ? 0 : dx, dy: gesture.resize ? 0 : dy, width: section.width + (gesture.resize ? dx : 0) };
        publish(position, gesture.key);
    };
    const finish = (commit: boolean) => {
        const gesture = active.current;
        active.current = null;
        context?.gesture(false, 'frame');
        if (!gesture)
            return;
        if (!commit || cameraOwnsGesture(root.current) || latest.current?.blocked || JSON.stringify(latest.current?.design.layout) !== gesture.key) {
            setPreview(null);
            project(null);
            return;
        }
        const next = structuredClone(gesture.layout), frame = next.frames[section.sectionId];
        if (isTotals) {
            if (gesture.resize)
                next.totals.widthMm += gesture.dx;
            else {
                next.totals.xMm += gesture.dx;
                next.totals.gapMm += gesture.dy;
            }
        }
        else if (frame) {
            if (gesture.resize)
                frame.widthMm += gesture.dx;
            else {
                frame.xMm += gesture.dx;
                if (section.fragmentIndex > 0)
                    frame.continuation.topMm += gesture.dy;
                else
                    frame.yMm += gesture.dy;
            }
        }
        if (JSON.stringify(next) === JSON.stringify(gesture.layout)) { traceInteraction('noop', { adapter: 'frame' }); setPreview(null); project(null); return }
        const accepted = context!.command({ kind: 'set-layout', expected: gesture.layout, layout: next }, gesture.resize ? 'Resize structured frame' : 'Move structured frame');
        // Parent drops the projection as soon as this page is replaced. Keep its last
        // translation through resolution, without scaling glyphs or waiting for save.
        if (!accepted) {
            setPreview(null);
            project(null);
        }
        else
            publish({ dx: gesture.resize ? 0 : gesture.dx, dy: gesture.resize ? 0 : gesture.dy, width: section.width + (gesture.resize ? gesture.dx : 0) }, JSON.stringify(next));
    };
    const bounds = preview?.page === page ? { ...section, x: section.x + preview.dx, y: section.y + preview.dy, width: preview.width } : section;
    return <g ref={root} onPointerMove={event => {
        const gesture = active.current; if (gesture && (gesture.pointerId === undefined || gesture.pointerId === event.pointerId) && (event.buttons || event.pointerType === 'touch'))
            update((event.clientX - gesture.x) * gesture.scale, (event.clientY - gesture.y) * gesture.scale, event.altKey);
    }} onPointerUp={event => { event.stopPropagation(); if (active.current?.pointerId === undefined || active.current.pointerId === event.pointerId) finish(true); }} onPointerCancel={() => finish(false)} onLostPointerCapture={() => {
        if (active.current)
            finish(false);
    }} onKeyDown={event => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            if (active.current)
                finish(false);
            else
                context?.select('none');
        }
    }}>
        <rect {...section} onDoubleClick={() => {
            const definition = context?.design.sections.find(value => value.id === section.sectionId.replace(/:totals$/, '')); if (definition)
                context?.editContent?.(definition.kind);
        }} className="canvas-section-hit" role="button" tabIndex={0} aria-label={`Select section ${section.sectionId}`} data-selection={`section:${section.sectionId}`} data-page={page.index} aria-pressed={context?.selections.includes(`section:${section.sectionId}`)} onPointerDown={event => begin(event)} onClick={event => {
            if (!event.shiftKey && !(context?.selections.length ?? 0))
                context?.select(`section:${section.sectionId}`, false, page.index);
        }} onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                context?.select(`section:${section.sectionId}`);
            } if (selected && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key) && !disabled && layout) {
                event.preventDefault();
                event.stopPropagation();
                const step = event.shiftKey ? 10 : 1, dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0, dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
                active.current = { layout, x: 0, y: 0, dx: 0, dy: 0, scale: 1, resize: false, key: JSON.stringify(layout) };
                update(dx, dy, true);
                finish(true);
            }
        }} />
        {preview?.page === page && preview.guides?.map(guide => <line key={guide.axis} className="canvas-snap-guide" pointerEvents="none" x1={guide.axis === 'x' ? guide.position : 0} x2={guide.axis === 'x' ? guide.position : 210} y1={guide.axis === 'y' ? guide.position : 0} y2={guide.axis === 'y' ? guide.position : 297} />)}
        {selected && (!touch || context?.touchMode === 'resize') && <><rect {...bounds} fill="none" className="canvas-frame-outline" pointerEvents="none" /><rect x={bounds.x + bounds.width - 2} y={bounds.y + Math.min(bounds.height, 20) / 2 - 2} width={touch ? 44 / unit : 4} height={touch ? 44 / unit : 4} className="canvas-resize" role="button" tabIndex={0} aria-label={`Resize section ${section.sectionId} width`} onPointerDown={event => begin(event, true)} onKeyDown={event => {
            if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && layout && !disabled) {
                event.preventDefault();
                event.stopPropagation();
                active.current = { layout, x: 0, y: 0, dx: 0, dy: 0, scale: 1, resize: true, key: JSON.stringify(layout) };
                update((event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 10 : 1), 0, true);
                finish(true);
            }
        }} /></>}
    </g>;
}
