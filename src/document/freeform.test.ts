import { readFile } from 'node:fs/promises';
import { beforeAll, expect, it } from 'vitest';
import { createTextMeasurer, type TextMeasurer } from './text';
import { resolveInvoice, invoiceRenderInput } from '../application/invoices/render-input';
import { resolveDocument } from './layout';
import {createElement} from '../domain/template/elements'
import { realInvoice } from '../../tests/fixtures/real-invoices';
import { starterDesign } from '../domain/template/snapshots';
import { changeLayoutMode } from '../domain/template/layout-mode';
import { pageFlowTop } from './design-parameters';
import { designSnapshotV2Schema } from '../domain/template/model';
import { DesignHistory } from '../editor/design-history';
import { exportPdf } from './pdf';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
let measurer: TextMeasurer, font: Uint8Array;
beforeAll(async () => { font = new Uint8Array(await readFile('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff')); measurer = createTextMeasurer(font); });
it.each(['forma-classic', 'editorial'] as const)('converts %s without changing short/multipage geometry or furniture, and undoes independently', kind => {
    for (const count of [1, 50, 200]) {
        const source = starterDesign(kind, 'freeform-test'), invoice = realInvoice(count), before = resolveInvoice(invoice, measurer, source);
        const design = changeLayoutMode(source, 'freeform', before, pageFlowTop(source, measurer));
        const after = resolveInvoice(invoice, measurer, design);
        expect(after.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
        expect(after.pages).toEqual(before.pages);
        const history = new DesignHistory();
        history.apply(source, { kind: 'replace-design', design }, 'Freeform');
        expect(history.undo()).toEqual(source);
        expect(history.redo()).toEqual(design);
        const flow = changeLayoutMode(design, 'flow', after, pageFlowTop(source, measurer));
        expect(resolveInvoice(invoice, measurer, flow).pages).toEqual(before.pages);
    }
});
it('reflows narrower tables, keeps totals after the last row and exports the same selectable financial text', async () => {
    const invoice = realInvoice(200), source = starterDesign('editorial', 'narrow');
    const design = changeLayoutMode(source, 'freeform', resolveInvoice(invoice, measurer, source), pageFlowTop(source, measurer));
    design.layout!.frames.items!.widthMm = 140;
    design.layout!.totals = { xMm: 40, gapMm: 8, widthMm: 100, alignment: 'end' };
    const document = resolveInvoice(invoice, measurer, design);
    expect(document.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
    const fragments = document.pages.flatMap(page => page.sections.map(section => ({ ...section, pageIndex: page.index })));
    const table = fragments.filter(s => s.sectionId === 'items').at(-1)!, total = fragments.find(s => s.sectionId === 'items:totals')!;
    expect(total.pageIndex).toBeGreaterThanOrEqual(table.pageIndex);
    if (total.pageIndex === table.pageIndex)
        expect(total.y).toBeGreaterThanOrEqual(table.y + table.height + 8);
    const bytes = await exportPdf(document, font, { revision: 7, acknowledgedRevision: 7, documentKey: document.exportKey, acknowledgedDocumentKey: document.exportKey });
    const task = getDocument({ data: bytes, useSystemFonts: false });
    try {
        const pdf = await task.promise;
        expect(pdf.numPages).toBe(document.pages.length);
        let text = '';
        for (let n = 1; n <= pdf.numPages; n++)
            text += (await (await pdf.getPage(n)).getTextContent()).items.filter(v => 'str' in v).map(v => v.str).join(' ');
        expect(text).toContain('TOTAL DUE');
        expect(text).toContain(invoice.totalMinor.slice(0, -2));
    }
    finally {
        await task.destroy();
    }
});
it('rejects cyclic/unknown frames and unsupported capability versions while allowing blank designs', () => {
    const source = starterDesign('editorial', 'invalid-frame'), design = changeLayoutMode(source, 'freeform', resolveInvoice(realInvoice(1), measurer, source), pageFlowTop(source, measurer));
    expect(designSnapshotV2Schema.safeParse({ ...design, layout: { ...design.layout, version: 2 } }).success).toBe(false);
    design.layout!.frames.identity!.anchor = { kind: 'after', sectionId: 'identity' };
    expect(designSnapshotV2Schema.safeParse(design).success).toBe(false);
    const blank = starterDesign('blank', 'blank-frame');
    expect(designSnapshotV2Schema.safeParse(changeLayoutMode(blank, 'freeform', resolveInvoice(realInvoice(1), measurer, blank), 22)).success).toBe(true);
});
it('keeps long content in explicit continuation frames, followers after final fragments and content recoverable through invalid layouts', () => {
    const invoice = realInvoice(50, { seller: { name: 'Long Seller', address: 'A long address line, building and district. '.repeat(40), email: '' }, notes: 'Long notes with measured content. '.repeat(90) });
    const source = starterDesign('editorial', 'long-frames'), design = changeLayoutMode(source, 'freeform', resolveInvoice(invoice, measurer, source), pageFlowTop(source, measurer));
    design.layout!.frames.seller!.widthMm = 35;
    design.layout!.frames.seller!.continuation = { topMm: 35, bottomMm: 260 };
    const document = resolveInvoice(invoice, measurer, design), fragments = document.pages.flatMap(page => page.sections.map(section => ({ ...section, pageIndex: page.index })));
    expect(document.diagnostics.filter(issue => issue.severity === 'error')).toEqual([]);
    expect(fragments.filter(section => section.sectionId === 'seller').length).toBeGreaterThan(1);
    expect(fragments.filter(section => section.sectionId === 'seller' && section.fragmentIndex > 0).every(section => section.y >= 35 && section.y + section.height <= 260 + .001)).toBe(true);
    const total = fragments.find(section => section.sectionId === 'items:totals')!, notes = fragments.find(section => section.sectionId === 'notes')!;
    expect(notes.pageIndex).toBeGreaterThanOrEqual(total.pageIndex);
    design.layout!.frames.items!.widthMm = 10;
    const invalid = resolveInvoice(invoice, measurer, design);
    expect(invalid.diagnostics.some(issue => issue.code === 'INVALID_TABLE_WIDTH' || issue.code === 'CELL_OVERFLOW')).toBe(true);
    expect(invoice.items).toHaveLength(50);
    design.layout!.frames.items!.widthMm = 166;
    design.layout!.frames.client!.anchor = { kind: 'page', index: 0 };
    design.layout!.frames.client!.yMm = design.layout!.frames.identity!.yMm;
    expect(resolveInvoice(invoice, measurer, design).diagnostics.some(issue => issue.code === 'STRUCTURED_OVERLAP')).toBe(true);
});
it('keeps a zero-row/incomplete design saveable while invoice export validation remains separate', () => {
    const source = starterDesign('editorial', 'empty-frames'), input = invoiceRenderInput(realInvoice(1), source);
    input.items = [];
    input.invoice!.totalMinor = '0';
    const before = resolveDocument(input, measurer), design = changeLayoutMode(source, 'freeform', before, pageFlowTop(source, measurer));
    expect(designSnapshotV2Schema.safeParse(design).success).toBe(true);
    expect(resolveDocument({ ...input, design }, measurer).pages).toEqual(before.pages);
});

it('hides specific-page decorations with a diagnostic when pagination no longer contains their page',()=>{
 const source=starterDesign('editorial','page-anchor');source.decorations=[{...createElement('rectangle','last-page',source),anchor:{kind:'page',scope:'specific',index:5,referenceBox:'page'}}];
 const document=resolveInvoice(realInvoice(1),measurer,source);
 expect(document.pages.flatMap(page=>page.primitives).some(p=>p.sourceId==='last-page')).toBe(false);
 expect(document.diagnostics).toContainEqual(expect.objectContaining({code:'MISSING_ANCHOR',sourceId:'last-page',severity:'warning'}));
});
