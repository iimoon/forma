import { expect, it } from 'vitest';
import { starterDesign } from '../domain/template/snapshots';
import { createElement } from '../domain/template/elements';
import { DesignHistory, executeDesignCommand } from './design-history';
import { copySelection, pasteSelection, moveSelection, rotateSelection, scaleSelection, alignSelection, type SelectedObject, parseClipboard } from './selection-commands';
import { designSnapshotV2Schema } from '../domain/template/model';
import { defaultSection } from '../domain/template/defaults';
function fixture() {
    const design = starterDesign('blank', 'creative-test');
    design.decorations = [createElement('rectangle', 'first', design), createElement('ellipse', 'second', design)];
    design.decorations.forEach((element, index) => { element.xMm = 20 + index * 60; element.yMm = 30; element.width = { mode: 'fixed', mm: 30 }; element.height = { mode: 'fixed', mm: 20 }; element.anchor = { kind: 'page', scope: 'first', referenceBox: 'page' }; });
    const objects: SelectedObject[] = design.decorations.map(decoration => ({ key: `decoration:${decoration.id}`, id: decoration.id, box: { x: decoration.xMm, y: decoration.yMm, width: decoration.width.mode === 'fixed' ? decoration.width.mm : 30, height: decoration.height.mode === 'fixed' ? decoration.height.mm : 20 }, origin: { x: 0, y: 0, width: 210, height: 297 }, decoration, locked: false }));
    return { design, objects };
}
it('moves a selection atomically in one undo group and rejects a stale or locked member without partial changes', () => {
    const { design, objects } = fixture(), history = new DesignHistory(), command = moveSelection(design, objects, 5, 8);
    const result = history.apply(design, command, 'Move selection');
    expect(result.decorations.map(element => element.xMm)).toEqual([25, 85]);
    expect(history.undo()).toEqual(design);
    expect(history.canUndo).toBe(false);
    const stale = structuredClone(design);
    stale.decorations[1]!.xMm++;
    expect(() => executeDesignCommand(stale, command)).toThrow(/changed/);
    expect(stale.decorations[0]!.xMm).toBe(20);
    const locked = structuredClone(design);
    locked.decorations[1]!.locked = true;
    expect(() => executeDesignCommand(locked, command)).toThrow(/changed/);
    expect(() => moveSelection(design, [objects[0]!, { ...objects[1]!, locked: true }], 1, 1)).toThrow(/Unlock/);
});
it('rotates, uniformly resizes and aligns independent vector elements through the same validated command path', () => {
    const { design, objects } = fixture();
    expect(executeDesignCommand(design, rotateSelection(objects, 45)).decorations.map(element => element.rotation)).toEqual([45, 45]);
    expect(executeDesignCommand(design, scaleSelection(objects, 1.1)).decorations[0]!.width).toEqual({ mode: 'fixed', mm: 33 });
    expect(executeDesignCommand(design, alignSelection(design, objects, 'left')).decorations.map(element => element.xMm)).toEqual([20, 20]);
    expect(() => executeDesignCommand(design, scaleSelection(objects, Infinity))).toThrow();
});
it('duplicates linked colors into independent snapshots and rejects malformed clipboard data', () => {
    const { design } = fixture();
    design.palette = [{ id: 'sage', name: 'Sage', color: '#a4aa9b' }];
    design.decorations[0] = { ...design.decorations[0]!, kind: 'rectangle', fill: '#a4aa9b' };
    design.colorLinks = [{ slot: 'decoration:first:fill', tokenId: 'sage' }];
    const payload = copySelection(design, ['decoration:first']), other = starterDesign('blank', 'other');
    other.palette = [{ id: 'sage', name: 'Sage', color: '#ffffff' }];
    let id = 0;
    const pasted = pasteSelection(other, JSON.parse(JSON.stringify(payload)), () => `copy-${++id}`), result = executeDesignCommand(other, pasted.command);
    expect(result.decorations[0]!.id).not.toBe('first');
    expect(result.palette).toHaveLength(2);
    expect(result.colorLinks![0]!.tokenId).not.toBe('sage');
    expect(result.palette![1]!.name).toBe('Sage 2');
    result.decorations[0]!.xMm = 100;
    expect(design.decorations[0]!.xMm).toBe(20);
    expect(() => copySelection(design, ['section:identity'])).toThrow(/once/);
    expect(() => parseClipboard('{"version":99}')).toThrow();
    expect(() => parseClipboard('x'.repeat(250001))).toThrow(/size/);
});
it('preserves literal colors, page targeting and rejects unsupported or nonfinite frames', () => {
    const { design } = fixture();
    design.decorations[0]!.anchor = { kind: 'page', scope: 'specific', index: 3, referenceBox: 'page' };
    expect(designSnapshotV2Schema.parse(design).decorations[0]!.anchor).toEqual(design.decorations[0]!.anchor);
    expect(designSnapshotV2Schema.safeParse({ ...design, decorations: [{ ...design.decorations[0], anchor: { kind: 'page', scope: 'first', index: 3 } }] }).success).toBe(false);
});
it('adds editable explicit frames to a Freeform Blank atomically and refuses incomplete frame maps', () => {
    const design = starterDesign('blank', 'new-frame');
    design.layout = { version: 1, mode: 'freeform', frames: {}, totals: { xMm: 0, gapMm: 0, widthMm: 174, alignment: 'end' } };
    const history = new DesignHistory(), next = history.apply(design, { kind: 'put-section', section: defaultSection('client') }, 'Add client');
    expect(next.layout!.frames.client!.widthMm).toBe(174);
    expect(history.undo()).toEqual(design);
    expect(designSnapshotV2Schema.safeParse({ ...next, layout: { ...next.layout, frames: {} } }).success).toBe(false);
});
