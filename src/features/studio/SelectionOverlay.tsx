import {traceInteraction} from '../../services/interaction-trace'
import {useCanvasUnit,useTouchInput} from './mobile-editor'
import {cameraOwnsGesture,useCanvasGestureCancel} from './canvas-gesture'
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import {makeMoveable,Draggable,Resizable,Rotatable,Snappable,type MoveableProps,type Able} from 'react-moveable';
// Upstream Snappable widens its valid dragRelation literal; the assertion only repairs that declaration.
// Keep group support supplied by InitialMoveable, without unused warp/clip/pinch abilities.
const Moveable=makeMoveable<MoveableProps>([Draggable,Resizable,Rotatable,Snappable as Able<MoveableProps>]);
import Selecto from 'react-selecto';
import { CanvasContext } from './canvas-context';
import type { Box, ResolvedDocument, ResolvedPage } from '../../document/model';
import { selectionObjects, selectionBounds, moveSelection, transformDecorativeGroup, type SelectedObject } from '../../editor/selection-commands';
import { snapBox } from '../../editor/design-geometry';
import { executeDesignCommand } from '../../editor/design-history';
export type SelectionProjection = {
    page: ResolvedPage;
    key: string;
    committed: boolean;
    objects: readonly SelectedObject[];
    values: ReadonlyMap<string, {
        box: Box;
        rotation: number;
    }>;
};
export function SelectionOverlay({ page, document, getRoot, project, pending }: {
    page: ResolvedPage;
    document: ResolvedDocument;
    getRoot: () => HTMLDivElement | null;
    project: (value: SelectionProjection | null) => void;
    pending: boolean;
}) {
    const touch=useTouchInput(),screenUnit=useCanvasUnit(getRoot);
    const context = useContext(CanvasContext), [root, setRoot] = useState<HTMLDivElement | null>(null), [unit, setUnit] = useState(1), [targets, setTargets] = useState<HTMLElement[]>([]);
    const nodes = useRef(new Map<string, HTMLDivElement>()), moveable = useRef<InstanceType<typeof Moveable> | null>(null);
    const latest = useRef(context);
    useEffect(() => { latest.current = context; });
    const active = useRef<{
        objects: SelectedObject[];
        key: string;
        values: Map<string, {
            box: Box;
            rotation: number;
        }>;
        mode: 'move' | 'resize' | 'rotate';
        dx: number;
        dy: number;
    } | null>(null);
    const resetTargets = () => { for (const [key, node] of nodes.current) {
        const object = active.current?.objects.find(object => object.key === key);
        if (object) {
            node.style.transform = `rotate(${object.decoration?.rotation ?? 0}deg)`;
            node.style.width = `${object.box.width * unit}px`;
            node.style.height = `${object.box.height * unit}px`;
        }
    } };
    const cancel = () => { if (active.current) {
        traceInteraction('cancel',{adapter:'selection',mode:active.current.mode});resetTargets();
        active.current = null;
        project(null);
        latest.current?.gesture(false, 'transform');
        moveable.current?.stopDrag();
    } };
    const cancelRef = useRef(cancel);
    useEffect(() => { cancelRef.current = cancel; });
    useEffect(() => { const keyboard = (event: KeyboardEvent) => { if (event.key === 'Escape' && active.current) {
        event.preventDefault();
        event.stopPropagation();
        cancelRef.current();
    } }; const blur = () => cancelRef.current(); window.addEventListener('keydown', keyboard, true); window.addEventListener('blur', blur); return () => { window.removeEventListener('keydown', keyboard, true); window.removeEventListener('blur', blur); cancelRef.current(); }; }, []);
    useEffect(() => {
        const element = getRoot();
        if (!element)
            return;
        const measure = () => { const svg = element.querySelector('svg'); if (svg)
            setUnit(svg.clientWidth / 210); };
        const frame = requestAnimationFrame(() => { setRoot(element); measure(); });
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => { cancelAnimationFrame(frame); observer.disconnect(); };
    }, [getRoot]);
    useCanvasGestureCancel(getRoot,()=>cancelRef.current());
    const key = JSON.stringify(context?.selections), designKey = JSON.stringify(context?.design);
    useEffect(() => { if (active.current && (context?.blocked || active.current.key !== designKey))
        cancelRef.current(); }, [designKey, context?.blocked]);
    useEffect(() => { const frame = requestAnimationFrame(() => { setTargets([...nodes.current.values()]); moveable.current?.updateRect(); }); return () => cancelAnimationFrame(frame); }, [key, unit, page, context?.selectionPage]);
    const targetElements = useCallback(() => Array.from(getRoot()?.querySelectorAll<SVGElement>('[data-selection]') ?? []), [getRoot]);
    if (!context || !root)
        return null;
    const objects = selectionObjects(context.design, document, page.index, context.selections), ownPage = context.selectionPage === page.index, complete = objects.length === context.selections.length;
    const usable = ownPage && complete && !context.blocked && !pending && objects.length > 0 && !objects.some(object => object.locked), multi = objects.length > 1, decorative = objects.every(object => object.decoration);
    const start = (mode: 'move' | 'resize' | 'rotate') => { if (cameraOwnsGesture(root)||!usable)
        return false; traceInteraction('start',{adapter:'selection',mode,count:objects.length});active.current = { objects, key: designKey, values: new Map(objects.map(object => [object.key, { box: { ...object.box }, rotation: object.decoration?.rotation ?? 0 }])), mode, dx: 0, dy: 0 }; context.gesture(true, 'transform'); return true; };
    const publish = () => { const value = active.current; if(value)traceInteraction('projection',{adapter:'selection',mode:value.mode,dx:value.dx,dy:value.dy});if (value)
        project({ page, key: value.key, committed: false, objects: value.objects, values: new Map(value.values) }); };
    const end = () => {
        const value = active.current;
        active.current = null;
        context.gesture(false, 'transform');
        if (!value)
            return;
        if (cameraOwnsGesture(root)||latest.current?.blocked || JSON.stringify(latest.current?.design) !== value.key) {
            project(null);
            return;
        }
        if (value.objects.every(object => { const next = value.values.get(object.key)!; return Math.abs(next.box.x - object.box.x) < .0005 && Math.abs(next.box.y - object.box.y) < .0005 && Math.abs(next.box.width - object.box.width) < .0005 && Math.abs(next.box.height - object.box.height) < .0005 && Math.abs(next.rotation - (object.decoration?.rotation ?? 0)) < .0005; })) {
            project(null);
            return;
        }
        const command = value.mode === 'move' ? moveSelection(context.design, value.objects, value.dx, value.dy) : transformDecorativeGroup(value.objects, value.values);
        if (context.command(command, `${value.mode} selection`))
            project({ page, key: JSON.stringify(executeDesignCommand(context.design, command)), committed: true, objects: value.objects, values: value.values });
        else
            project(null);
    };
    const updateDrag = (dx: number, dy: number) => { const value = active.current; if (!value)
        return; value.dx = dx / unit; value.dy = dy / unit; if (context.settings.snapping) {
        const before = selectionBounds(value.objects), candidate = { ...before, x: before.x + value.dx, y: before.y + value.dy }, targets = [...(page.printableBox ? [page.printableBox] : []), ...context.settings.guides.map(guide => ({ x: guide.axis === 'x' ? guide.mm : 0, y: guide.axis === 'y' ? guide.mm : 0, width: guide.axis === 'y' ? 210 : 0, height: guide.axis === 'x' ? 297 : 0 }))];
        if (context.settings.grid)
            targets.push({ x: Math.round(candidate.x / context.settings.gridMm) * context.settings.gridMm, y: Math.round(candidate.y / context.settings.gridMm) * context.settings.gridMm, width: 0, height: 0 });
        const snapped = snapBox(candidate, targets, 2).box;
        value.dx = snapped.x - before.x;
        value.dy = snapped.y - before.y;
    } for (const object of value.objects)
        value.values.set(object.key, { box: { ...object.box, x: object.box.x + value.dx, y: object.box.y + value.dy }, rotation: object.decoration?.rotation ?? 0 }); publish(); };
    return <>
    <Selecto container={root} dragContainer={root} selectableTargets={[targetElements]} selectByClick={false} selectFromInside={false} toggleContinueSelect={['shift']} hitRate={0} onDragStart={event => { if (touch || cameraOwnsGesture(root) || context.tool !== 'select' || context.blocked || pending || (event.inputEvent.target as Element)?.closest('input,textarea,button,.moveable-control,.moveable-area,.canvas-resize,.canvas-layout-aids'))
        event.stop(); }} onSelectEnd={event => { if (!context.blocked && !event.isClick && event.isDragStartEnd === false) {
        const keys = event.selected.map(element => element.getAttribute('data-selection')).filter((key): key is string => !!key);
        if (keys.length)
            context.selectMany(keys, page.index);
    } }}/>
    {ownPage && complete && objects.map(object => <div key={object.key} ref={node => { if (node)
        nodes.current.set(object.key, node);
    else
        nodes.current.delete(object.key); }} aria-hidden="true" className="canvas-transform-target" data-transform-key={object.key} style={{ left: object.box.x * unit, top: object.box.y * unit, width: object.box.width * unit, height: object.box.height * unit, transform: `rotate(${object.decoration?.rotation ?? 0}deg)` }}/>)}
    {usable && targets.length === objects.length && <Moveable ref={moveable} target={multi ? targets : targets[0]} container={root} origin={false} hideDefaultLines={!multi} draggable={multi&&(!touch||context.touchMode==='move')} resizable={multi && decorative&&(!touch||context.touchMode==='resize')} rotatable={decorative&&(!touch||context.touchMode==='rotate')} zoom={touch?44/14*unit/screenUnit:1} keepRatio={true} rotationPosition={['top-right', 'bottom-left']} controlPadding={7} snappable={context.settings.snapping} snapRotationDegrees={[-180, -135, -90, -45, 0, 45, 90, 135, 180]} snapRotationThreshold={3} useResizeObserver useMutationObserver onRotateStart={event => { if (!start('rotate')) {
            event.stopDrag();
            return;
        } event.set(objects[0]?.decoration?.rotation ?? 0); }} onRotate={event => { const value = active.current, object = value?.objects[0]; if (!value || !object)
            return; event.target.style.transform = event.transform; const rotation = event.beforeRotation; value.values.set(object.key, { box: object.box, rotation }); publish(); }} onRotateEnd={end} onDragGroupStart={event => { if (!start('move'))
            event.stopDrag(); }} onDragGroup={event => { event.events.forEach(value => value.target.style.transform = value.transform); const first = event.events[0]; if (first)
            updateDrag(first.beforeDist[0]!, first.beforeDist[1]!); }} onDragGroupEnd={end} onResizeGroupStart={event => { if (!start('resize'))
            event.stopDrag(); }} onResizeGroup={event => { const value = active.current; if (!value)
            return; for (const e of event.events) {
            const id = e.target.getAttribute('data-transform-key'), object = value.objects.find(object => object.key === id);
            if (!object)
                continue;
            e.target.style.width = `${e.width}px`;
            e.target.style.height = `${e.height}px`;
            e.target.style.transform = e.drag.transform;
            value.values.set(object.key, { box: { x: object.box.x + e.drag.beforeDist[0]! / unit, y: object.box.y + e.drag.beforeDist[1]! / unit, width: e.width / unit, height: e.height / unit }, rotation: object.decoration?.rotation ?? 0 });
        } publish(); }} onResizeGroupEnd={end} onRotateGroupStart={event => { if (!start('rotate')) {
            event.stopDrag();
            return;
        } event.events.forEach((value, index) => value.set(objects[index]?.decoration?.rotation ?? 0)); }} onRotateGroup={event => { const value = active.current; if (!value)
            return; for (const e of event.events) {
            const id = e.target.getAttribute('data-transform-key'), object = value.objects.find(object => object.key === id);
            if (!object)
                continue;
            e.target.style.transform = e.transform;
            value.values.set(object.key, { box: { ...object.box, x: object.box.x + e.drag.beforeDist[0]! / unit, y: object.box.y + e.drag.beforeDist[1]! / unit }, rotation: e.beforeRotation });
        } publish(); }} onRotateGroupEnd={end}/>}
  </>;
}
