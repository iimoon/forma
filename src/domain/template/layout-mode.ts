import { designSnapshotV2Schema, type DesignSnapshotV2, type SectionDefinition, type StructuredFrame } from './model';
import type { ResolvedDocument } from '../../document/model';
export function orderedSections(design: DesignSnapshotV2): SectionDefinition[] {
    if (design.layout?.mode !== 'freeform')
        return design.sections;
    const result: SectionDefinition[] = [], seen = new Set<string>();
    const visit = (section: SectionDefinition) => {
        if (seen.has(section.id))
            return;
        seen.add(section.id);
        const anchor = design.layout!.frames[section.id]?.anchor;
        if (anchor?.kind === 'after') {
            const parent = design.sections.find(value => value.id === anchor.sectionId.replace(/:totals$/, ''));
            if (parent)
                visit(parent);
        }
        result.push(section);
    };
    design.sections.forEach(visit);
    return result;
}
// Conversion consumes resolved frames, never customer text or frozen financial
// values. Existing furniture/preset, section styles and mode-specific frames stay
// in the snapshot; switching back to Flow is one reversible normal design command.
export function changeLayoutMode(input: DesignSnapshotV2, mode: 'flow' | 'freeform', document: ResolvedDocument, continuationTopMm: number): DesignSnapshotV2 {
    const design = designSnapshotV2Schema.parse(input);
    if (design.layout && design.sections.every(section => Object.hasOwn(design.layout!.frames, section.id)))
        return designSnapshotV2Schema.parse({ ...design, layout: { ...design.layout, mode } });
    if (mode === 'flow')
        return design;
    const fragments = document.pages.flatMap(page => page.sections.map(section => ({ ...section, pageIndex: page.index })));
    const frames: Record<string, StructuredFrame> = {};
    const items = design.sections.find(section => section.kind === 'items-totals');
    for (const section of design.sections) {
        if (design.layout && Object.hasOwn(design.layout.frames, section.id)) {
            frames[section.id] = design.layout.frames[section.id]!;
            continue;
        }
        const first = fragments.find(fragment => fragment.sectionId === section.id);
        const inset = section.spacing.insetMm;
        const isAfter = items && (section.kind === 'notes' || section.kind === 'payment');
        const notes = design.sections.find(value => value.kind === 'notes' && value.visible && design.sections.indexOf(value) < design.sections.indexOf(section));
        const parentId = isAfter ? (section.kind === 'payment' && notes ? notes.id : `${items.id}:totals`) : undefined;
        const parent = parentId ? fragments.filter(fragment => fragment.sectionId === parentId).at(-1) : undefined;
        const afterY = first && parent && first.pageIndex === parent.pageIndex ? first.y - parent.y - parent.height - section.spacing.beforeMm : section.kind === 'payment' && notes && !parent ? notes.spacing.afterMm : 0;
        frames[section.id] = { anchor: parentId ? { kind: 'after', sectionId: parentId } : { kind: 'page', index: first?.pageIndex ?? 0 },
            xMm: (first?.x ?? design.page.margins.left) - inset,
            yMm: Math.max(0, parentId ? afterY : first ? first.y - section.spacing.beforeMm : continuationTopMm),
            widthMm: first ? first.width + inset * 2 : 210 - design.page.margins.left - design.page.margins.right,
            continuation: { topMm: continuationTopMm, bottomMm: 297 - design.page.margins.bottom } };
    }
    const total = fragments.find(fragment => fragment.sectionId === `${items?.id}:totals`);
    const table = fragments.filter(fragment => fragment.sectionId === items?.id).at(-1);
    const label = document.pages.flatMap(page => page.primitives).find(p => p.kind === 'text' && p.sourceId === 'totals' && p.text.startsWith('TOTAL DUE'));
    return designSnapshotV2Schema.parse({ ...design, layout: { version: 1, mode, frames, totals: { xMm: total && table ? total.x - table.x : 0, gapMm: total && table && total.pageIndex === table.pageIndex ? Math.max(0, total.y - table.y - table.height) : 0, widthMm: total?.width ?? 174, alignment: 'end', ...(design.table.totalLabelAlignment !== 'end' && label && total ? { labelOffsetMm: label.x - total.x } : {}) } } });
}
