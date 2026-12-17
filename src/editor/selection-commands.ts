import { z } from 'zod';
import { decorationDefinitionSchema, designSnapshotV2Schema, type DesignSnapshotV2, type DecorationDefinition } from '../domain/template/model';
import { resourceSchema } from '../domain/template/resources';
import type { DesignCommand } from '../domain/template/commands';
import type { Box, ResolvedDocument } from '../document/model';
import { decorationPlacements } from '../document/decoration-geometry';
import { transformDecoration } from './design-geometry';
import { rotatedBounds } from '../document/transforms';
export type SelectedObject = {
    key: string;
    id: string;
    box: Box;
    origin: Box;
    decoration?: DecorationDefinition;
    continuation?: boolean;
    locked: boolean;
};
export function selectionObjects(design: DesignSnapshotV2, document: ResolvedDocument, pageIndex: number, keys: readonly string[]): SelectedObject[] {
    const page = document.pages[pageIndex];
    if (!page)
        return [];
    return keys.flatMap<SelectedObject>(key => {
        if (key.startsWith('decoration:')) {
            const element = design.decorations.find(value => value.id === key.slice(11));
            if (!element)
                return [];
            const placement = decorationPlacements(element, document.pages).find(value => value.pageIndex === pageIndex);
            return placement ? [{ key, id: element.id, box: placement.box, origin: placement.origin, decoration: element, locked: element.locked }] : [];
        }
        if (key.startsWith('section:') && design.layout?.mode === 'freeform') {
            const section = page.sections.find(value => value.sectionId === key.slice(8));
            if (section)
                return [{ key, id: section.sectionId, box: section, origin: { x: 0, y: 0, width: 210, height: 297 }, continuation: section.fragmentIndex > 0, locked: false }];
        }
        return [];
    });
}
export function selectionBounds(objects: readonly SelectedObject[]): Box {
    const boxes = objects.map(object => object.decoration?.rotation ? rotatedBounds(object.box, { degrees: object.decoration.rotation, cx: object.box.x + object.box.width / 2, cy: object.box.y + object.box.height / 2 }) : object.box);
    const x = Math.min(...boxes.map(box => box.x)), y = Math.min(...boxes.map(box => box.y));
    return { x, y, width: Math.max(...boxes.map(box => box.x + box.width)) - x, height: Math.max(...boxes.map(box => box.y + box.height)) - y };
}
const round = (n: number) => Math.round(n * 1000) / 1000;
export function moveSelection(design: DesignSnapshotV2, objects: readonly SelectedObject[], dx: number, dy: number): DesignCommand {
    if (objects.some(object => object.locked))
        throw new Error('Unlock the whole selection before moving it.');
    const commands: DesignCommand[] = [], layout = design.layout ? structuredClone(design.layout) : undefined;
    const ids = new Set(objects.filter(object => !object.decoration).map(object => object.id));
    const followsSelected = (id: string, seen = new Set<string>()): boolean => {
        if (ids.has(id) || (id.endsWith(':totals') && ids.has(id.replace(/:totals$/, ''))))
            return true;
        if (seen.has(id))
            return false;
        seen.add(id);
        const anchor = layout?.frames[id.replace(/:totals$/, '')]?.anchor;
        return anchor?.kind === 'after' ? followsSelected(anchor.sectionId, seen) : false;
    };
    let changedLayout = false;
    for (const object of objects) {
        if (object.decoration) {
            commands.push({ kind: 'transform-decoration', expected: object.decoration, decoration: transformDecoration(object.decoration, object.origin, { ...object.box, x: object.box.x + dx, y: object.box.y + dy }) });
            continue;
        }
        if (!layout)
            continue;
        changedLayout = true;
        if (object.id.endsWith(':totals')) {
            const parent = object.id.replace(/:totals$/, '');
            if (!followsSelected(parent)) {
                layout.totals.xMm = round(layout.totals.xMm + dx);
                layout.totals.gapMm = round(layout.totals.gapMm + dy);
            }
        }
        else {
            const frame = layout.frames[object.id];
            if (!frame)
                throw new Error('A selected frame is missing.');
            frame.xMm = round(frame.xMm + dx);
            if (object.continuation)
                frame.continuation.topMm = round(frame.continuation.topMm + dy);
            else if (frame.anchor.kind === 'page' || !followsSelected(frame.anchor.sectionId))
                frame.yMm = round(frame.yMm + dy);
        }
    }
    if (layout && changedLayout)
        commands.push({ kind: 'set-layout', expected: design.layout, layout });
    return { kind: 'batch', commands };
}
export function alignSelection(design: DesignSnapshotV2, objects: readonly SelectedObject[], mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'horizontal' | 'vertical'): DesignCommand {
    if (objects.length < 2)
        throw new Error('Select at least two elements.');
    if (objects.some(object => !object.decoration))
        throw new Error('Align decorations as a group. Position content-driven sections using their frames.');
    const bounds = selectionBounds(objects), sorted = [...objects].sort((a, b) => mode === 'vertical' ? a.box.y - b.box.y : a.box.x - b.box.x);
    const total = objects.reduce((n, o) => n + (mode === 'vertical' ? o.box.height : o.box.width), 0), gap = ((mode === 'vertical' ? bounds.height : bounds.width) - total) / (objects.length - 1);
    let cursor = mode === 'vertical' ? bounds.y : bounds.x;
    return { kind: 'batch', commands: sorted.map(object => {
            const box = selectionBounds([object]);
            let dx = 0, dy = 0;
            if (mode === 'left')
                dx = bounds.x - box.x;
            if (mode === 'center')
                dx = bounds.x + bounds.width / 2 - box.x - box.width / 2;
            if (mode === 'right')
                dx = bounds.x + bounds.width - box.x - box.width;
            if (mode === 'top')
                dy = bounds.y - box.y;
            if (mode === 'middle')
                dy = bounds.y + bounds.height / 2 - box.y - box.height / 2;
            if (mode === 'bottom')
                dy = bounds.y + bounds.height - box.y - box.height;
            if (mode === 'horizontal') {
                dx = cursor - object.box.x;
                cursor += object.box.width + gap;
            }
            if (mode === 'vertical') {
                dy = cursor - object.box.y;
                cursor += object.box.height + gap;
            }
            const command = moveSelection(design, [object], dx, dy);
            return command.kind === 'batch' ? command.commands[0]! : command;
        }) };
}
export function transformDecorativeGroup(objects: readonly SelectedObject[], values: ReadonlyMap<string, {
    box: Box;
    rotation: number;
}>): DesignCommand {
    return { kind: 'batch', commands: objects.map(object => {
            if (!object.decoration || object.locked)
                throw new Error('Resize/rotate unlocked decorative elements. Structured frames retain content-driven height.');
            const value = values.get(object.key);
            if (!value)
                throw new Error('The selection changed.');
            const rotation = ((value.rotation + 180) % 360 + 360) % 360 - 180;
            return { kind: 'transform-decoration', expected: object.decoration, decoration: { ...transformDecoration(object.decoration, object.origin, value.box), rotation: Math.round(rotation * 1000) / 1000 } };
        }) };
}
export function rotateSelection(objects: readonly SelectedObject[], degrees: number): DesignCommand {
    const bounds = selectionBounds(objects), cx = bounds.x + bounds.width / 2, cy = bounds.y + bounds.height / 2, a = degrees * Math.PI / 180;
    return transformDecorativeGroup(objects, new Map(objects.map(object => { const dx = object.box.x + object.box.width / 2 - cx, dy = object.box.y + object.box.height / 2 - cy; return [object.key, { box: { ...object.box, x: cx + dx * Math.cos(a) - dy * Math.sin(a) - object.box.width / 2, y: cy + dx * Math.sin(a) + dy * Math.cos(a) - object.box.height / 2 }, rotation: (object.decoration?.rotation ?? 0) + degrees }]; })));
}
export function scaleSelection(objects: readonly SelectedObject[], factor: number): DesignCommand {
    const bounds = selectionBounds(objects);
    return transformDecorativeGroup(objects, new Map(objects.map(object => [object.key, { box: { x: bounds.x + (object.box.x - bounds.x) * factor, y: bounds.y + (object.box.y - bounds.y) * factor, width: object.box.width * factor, height: object.box.height * factor }, rotation: object.decoration?.rotation ?? 0 }])));
}
const clipboardSchema = z.object({ version: z.literal(1), elements: z.array(decorationDefinitionSchema).max(50), resources: z.array(resourceSchema).max(30), palette: z.array(z.object({ id: z.string(), name: z.string(), color: z.string() })).max(32), links: z.array(z.object({ slot: z.string(), tokenId: z.string() })).max(120) }).strict();
export type ElementClipboard = z.infer<typeof clipboardSchema>;
export function copySelection(design: DesignSnapshotV2, keys: readonly string[]): ElementClipboard {
    if (keys.some(key => !key.startsWith('decoration:')))
        throw new Error('Invoice sections occur once. Copy decorative elements or edit section content in Content view.');
    const elements = design.decorations.filter(element => keys.includes(`decoration:${element.id}`)), resourceIds = new Set(elements.flatMap(element => element.kind === 'image' ? [element.resourceId] : []));
    return clipboardSchema.parse({ version: 1, elements, resources: (design.resources ?? []).filter(resource => resourceIds.has(resource.id)), palette: design.palette ?? [], links: (design.colorLinks ?? []).filter(link => elements.some(element => link.slot.startsWith(`decoration:${element.id}:`))) });
}
export function pasteSelection(design: DesignSnapshotV2, input: unknown, newId: () => string): {
    command: DesignCommand;
    keys: string[];
} {
    const payload = clipboardSchema.parse(input), next = designSnapshotV2Schema.parse(design), keys: string[] = [], idMap = new Map<string, string>(), tokenMap = new Map<string, string>();
    for (const element of payload.elements) {
        const id = newId();
        idMap.set(element.id, id);
        keys.push(`decoration:${id}`);
        next.decorations.push({ ...element, id, name: `${element.name.slice(0, 90)} copy`, xMm: element.xMm + 5, yMm: element.yMm + 5 });
    }
    const resources = next.resources ?? [];
    for (const resource of payload.resources)
        if (!resources.some(value => value.id === resource.id))
            resources.push(resource);
    if (resources.length)
        next.resources = resources;
    for (const link of payload.links) {
        const token = payload.palette.find(token => token.id === link.tokenId);
        if (!token)
            throw new Error('Copied color reference is invalid.');
        let id = tokenMap.get(token.id);
        if (!id) {
            const existing = next.palette?.find(value => value.id === token.id && value.color.toLowerCase() === token.color.toLowerCase());
            id = existing?.id ?? newId();
            tokenMap.set(token.id, id);
            if (!existing) {
                let name = token.name, index = 2;
                while (next.palette?.some(value => value.name.toLowerCase() === name.toLowerCase()))
                    name = `${token.name.slice(0, 40)} ${index++}`;
                next.palette = [...(next.palette ?? []), { ...token, id, name }];
            }
        }
        const old = payload.elements.find(element => link.slot.startsWith(`decoration:${element.id}:`))!;
        next.colorLinks = [...(next.colorLinks ?? []), { slot: link.slot.replace(`decoration:${old.id}:`, `decoration:${idMap.get(old.id)}:`), tokenId: id }];
    }
    return { command: { kind: 'replace-design', design: designSnapshotV2Schema.parse(next) }, keys };
}
export function parseClipboard(text: string): ElementClipboard { if (text.length > 250000)
    throw new Error('Copied elements exceed the safe clipboard size.'); return clipboardSchema.parse(JSON.parse(text)); }
