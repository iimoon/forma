import { useContext, useEffect, useId, useRef, useState, type PointerEvent } from 'react';
import { CanvasContext } from './canvas-context';
import type { ResolvedPage } from '../../document/model';
export function LayoutAids({ page }: {
    page: ResolvedPage;
}) {
    const context = useContext(CanvasContext), pattern = useId(), active = useRef<{
        axis: 'x' | 'y';
        id?: string;
    } | null>(null), [temporary, setTemporary] = useState<{
        axis: 'x' | 'y';
        mm: number;
        id?: string;
    } | null>(null);
    const latest = useRef(context);
    useEffect(() => { latest.current = context; });
    useEffect(() => {
        const cancel = () => {
            if (active.current) {
                active.current = null;
                setTemporary(null);
                latest.current?.gesture(false, 'guides');
            }
        }; window.addEventListener('blur', cancel); return () => { window.removeEventListener('blur', cancel); cancel(); };
    }, []);
    if (!context)
        return null;
    const { settings, setSettings } = context, margin = page.printableBox ?? { x: 18, y: 18, width: 174, height: 261 };
    const position = (event: PointerEvent<SVGElement>, axis: 'x' | 'y') => { const svg = event.currentTarget.ownerSVGElement!, box = svg.getBoundingClientRect(); return Math.round((axis === 'x' ? (event.clientX - box.x) * 210 / box.width : (event.clientY - box.y) * 297 / box.height) * 1000) / 1000; };
    const start = (event: PointerEvent<SVGElement>, axis: 'x' | 'y', id?: string) => {
        if (event.button !== 0)
            return; event.stopPropagation(); active.current = { axis, id }; setTemporary({ axis, mm: position(event, axis), id }); context.gesture(true, 'guides'); event.currentTarget.setPointerCapture(event.pointerId);
    };
    const finish = (save: boolean) => {
        const value = active.current; active.current = null; context.gesture(false, 'guides'); if (save && value && temporary && temporary.mm >= 0 && temporary.mm <= (value.axis === 'x' ? 210 : 297)) {
            const guides = value.id ? settings.guides.map(guide => guide.id === value.id ? { ...guide, mm: temporary.mm } : guide) : [...settings.guides, { id: crypto.randomUUID(), axis: value.axis, mm: temporary.mm }];
            setSettings({ ...settings, guides: guides.slice(0, 40) });
        } setTemporary(null);
    };
    const guide = (id: string, axis: 'x' | 'y', mm: number) => <line key={id} x1={axis === 'x' ? mm : 0} x2={axis === 'x' ? mm : 210} y1={axis === 'y' ? mm : 0} y2={axis === 'y' ? mm : 297} className="canvas-user-guide" role="slider" tabIndex={0} aria-label={`${axis === 'x' ? 'Vertical' : 'Horizontal'} guide`} aria-valuemin={0} aria-valuemax={axis === 'x' ? 210 : 297} aria-valuenow={mm} aria-orientation={axis === 'x' ? 'horizontal' : 'vertical'} onPointerDown={event => start(event, axis, id)} onKeyDown={event => {
        if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            event.stopPropagation();
            setSettings({ ...settings, guides: settings.guides.filter(value => value.id !== id) });
            return;
        } if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            event.stopPropagation();
            setSettings({ ...settings, guides: settings.guides.map(value => value.id === id ? { ...value, mm: event.key === 'Home' ? 0 : axis === 'x' ? 210 : 297 } : value) });
            return;
        } const negative = axis === 'x' ? 'ArrowLeft' : 'ArrowUp', positive = axis === 'x' ? 'ArrowRight' : 'ArrowDown'; if (event.key === negative || event.key === positive) {
            event.preventDefault();
            event.stopPropagation();
            const next = mm + (event.key === negative ? -1 : 1) * (event.shiftKey ? 10 : 1);
            if (next >= 0 && next <= (axis === 'x' ? 210 : 297))
                setSettings({ ...settings, guides: settings.guides.map(value => value.id === id ? { ...value, mm: next } : value) });
        }
    }} />;
    return <g className="canvas-layout-aids" onPointerMove={event => {
        if (active.current && event.buttons) {
            event.stopPropagation();
            setTemporary({ axis: active.current.axis, mm: position(event, active.current.axis), id: active.current.id });
        }
    }} onPointerUp={event => {
        if (active.current) {
            event.stopPropagation();
            finish(true);
        }
    }} onPointerCancel={() => finish(false)} onLostPointerCapture={() => {
        if (active.current)
            finish(false);
    }} onKeyDown={event => {
        if (event.key === 'Escape' && active.current) {
            event.preventDefault();
            event.stopPropagation();
            finish(false);
        }
    }}>
        {settings.grid && <g pointerEvents="none" aria-hidden="true"><defs><pattern id={pattern} width={settings.gridMm} height={settings.gridMm} patternUnits="userSpaceOnUse"><path d={`M ${settings.gridMm} 0 L 0 0 0 ${settings.gridMm}`} fill="none" stroke="currentColor" strokeWidth="0.15" /></pattern></defs><rect width={210} height={297} fill={`url(#${pattern})`} opacity={.17} /></g>}
        {settings.margins && <rect {...margin} className="canvas-margin-overlay" pointerEvents="none" aria-hidden="true" />}
        {settings.rulers && <g className="canvas-rulers"><rect x={0} y={0} width={210} height={6} role="button" tabIndex={0} aria-label="Drag horizontal ruler to add a horizontal guide" onPointerDown={event => start(event, 'y')} onKeyDown={event => {
            if (event.key === 'Enter') {
                event.preventDefault();
                setSettings({ ...settings, guides: [...settings.guides, { id: crypto.randomUUID(), axis: 'y' as const, mm: 148.5 }].slice(0, 40) });
            }
        }} /><rect x={0} y={6} width={6} height={291} role="button" tabIndex={0} aria-label="Drag vertical ruler to add a vertical guide" onPointerDown={event => start(event, 'x')} onKeyDown={event => {
            if (event.key === 'Enter') {
                event.preventDefault();
                setSettings({ ...settings, guides: [...settings.guides, { id: crypto.randomUUID(), axis: 'x' as const, mm: 105 }].slice(0, 40) });
            }
        }} />{Array.from({ length: 21 }, (_, n) => <g key={n} pointerEvents="none" aria-hidden="true"><line x1={n * 10} x2={n * 10} y1={4} y2={6} />{n % 5 === 0 && n > 0 && <text x={n * 10 + .5} y={3.5}>{n * 10}</text>}</g>)}{Array.from({ length: 29 }, (_, n) => <g key={n} pointerEvents="none" aria-hidden="true"><line x1={4} x2={6} y1={(n + 1) * 10} y2={(n + 1) * 10} />{n % 5 === 4 && <text x={.5} y={(n + 1) * 10 - 1}>{(n + 1) * 10}</text>}</g>)}</g>}
        {settings.guides.map(value => guide(value.id, value.axis, temporary && temporary.id === value.id ? temporary.mm : value.mm))}
        {temporary && !temporary.id && <line x1={temporary.axis === 'x' ? temporary.mm : 0} x2={temporary.axis === 'x' ? temporary.mm : 210} y1={temporary.axis === 'y' ? temporary.mm : 0} y2={temporary.axis === 'y' ? temporary.mm : 297} className="canvas-user-guide" pointerEvents="none" />}
    </g>;
}
