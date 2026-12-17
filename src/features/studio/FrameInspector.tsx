import type { DesignSnapshotV2, StructuredFrame } from '../../domain/template/model';
import type { DesignCommand } from '../../domain/template/commands';
export function FrameInspector({ design, id, command }: {
    design: DesignSnapshotV2;
    id: string;
    command: (command: DesignCommand, label: string, group?: string) => boolean;
}) {
    const layout = design.layout;
    if (layout?.mode !== 'freeform')
        return null;
    const frame = layout.frames[id], isTotals = id.endsWith(':totals');
    const value = (label: string, current: number, min: number, max: number, apply: (value: number) => void) => <label className="studio-field">{label}<input type="number" value={current} min={min} max={max} step="0.5" onChange={event => { if (event.target.value && Number.isFinite(event.target.valueAsNumber) && event.target.valueAsNumber >= min && event.target.valueAsNumber <= max)
        apply(event.target.valueAsNumber); }}/></label>;
    const set = (next: StructuredFrame) => command({ kind: 'set-layout', layout: { ...layout, frames: { ...layout.frames, [id]: next } } }, 'Position structured block', `frame:${id}`);
    const total = (patch: Partial<typeof layout.totals>) => command({ kind: 'set-layout', layout: { ...layout, totals: { ...layout.totals, ...patch } } }, 'Position totals', `totals:${id}`);
    if (isTotals)
        return <fieldset className="property-group"><legend>Totals frame</legend><p className="studio-hint">Follows the final table fragment. Height fits the content.</p>{value('Totals X offset (mm)', layout.totals.xMm, -210, 210, xMm => total({ xMm }))}{value('Totals spacing (mm)', layout.totals.gapMm, 0, 100, gapMm => total({ gapMm }))}{value('Totals width (mm)', layout.totals.widthMm, 10, 210, widthMm => total({ widthMm }))}<label className="studio-field">Totals alignment<select value={layout.totals.alignment} onChange={event => total({ alignment: event.target.value as typeof layout.totals.alignment, labelOffsetMm: undefined })}><option value="start">Left</option><option value="center">Center</option><option value="end">Right</option></select></label></fieldset>;
    if (!frame)
        return <p className="studio-hint">Choose Flow then Freeform to initialize this section's frame.</p>;
    return <fieldset className="property-group"><legend>Freeform frame</legend><p className="studio-hint">Height follows content. Drag on the page or resize its width.</p><label className="studio-field">Frame attachment<select value={frame.anchor.kind === 'page' ? 'page' : frame.anchor.sectionId} onChange={event => set({ ...frame, anchor: event.target.value === 'page' ? { kind: 'page', index: 0 } : { kind: 'after', sectionId: event.target.value }, yMm: 0 })}><option value="page">Page</option>{design.sections.filter(section => section.id !== id).map(section => <option value={section.kind === 'items-totals' ? `${section.id}:totals` : section.id} key={section.id}>After {section.kind === 'items-totals' ? 'table & totals' : section.kind}</option>)}</select></label>{frame.anchor.kind === 'page' && value('Start page', frame.anchor.index + 1, 1, 100, index => { if (Number.isInteger(index))
        set({ ...frame, anchor: { kind: 'page', index: index - 1 } }); })}<div className="studio-pair">{value('Frame X (mm)', frame.xMm, 0, 209, xMm => set({ ...frame, xMm }))}{value('Frame Y / gap (mm)', frame.yMm, 0, 296, yMm => set({ ...frame, yMm }))}</div>{value('Frame width (mm)', frame.widthMm, 10, 210, widthMm => set({ ...frame, widthMm }))}<details><summary>Continuation frame</summary>{value('Continuation top (mm)', frame.continuation.topMm, 0, 296, topMm => set({ ...frame, continuation: { ...frame.continuation, topMm } }))}{value('Continuation bottom (mm)', frame.continuation.bottomMm, 1, 297, bottomMm => set({ ...frame, continuation: { ...frame.continuation, bottomMm } }))}</details></fieldset>;
}
