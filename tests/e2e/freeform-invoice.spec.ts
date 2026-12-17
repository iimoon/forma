import { test, expect } from '@playwright/test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFile } from 'node:fs/promises';
import {setCanvasViewMenu} from '../helpers/canvas-view';
test('Freeform real content, committed offline PDF, direct content entry and view tools preserve the invoice', async ({ page, context }) => {
    await page.goto('/app/invoices/new');
    await page.getByRole('button', { name: 'Create local draft', exact: true }).click();
    await page.getByLabel('Seller name', { exact: false }).fill('Frame Seller');
    await page.getByLabel('Client name', { exact: false }).fill('Frame Client');
    await page.getByLabel('Due date', { exact: false }).fill('2026-12-20');
    await page.getByRole('button', { name: 'Add line item', exact: true }).click();
    await page.getByLabel('Description 1', { exact: false }).fill('A measured design service');
    await page.getByLabel('Unit price 1', { exact: false }).fill('123.45');
    await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally');
    const views = page.getByRole('group', { name: 'Editor view' });
    await views.getByRole('button', { name: 'Design', exact: true }).click();
    await page.getByRole('button', { name: 'Freeform', exact: true }).click();
    await expect(page.locator('.invoice-preview-note')).not.toContainText('Updating');
    await page.getByRole('button', { name: 'Select section seller', exact: true }).dblclick();
    await expect(page.getByLabel('Seller name', { exact: false })).toBeFocused();
    await page.getByLabel('Seller name', { exact: false }).fill('Frame Seller Updated');
    await views.getByRole('button', { name: 'Design', exact: true }).click();
    await expect(page.locator('.invoice-preview-note')).not.toContainText('Updating');
    const counter = await page.locator('.invoice-paper-stack').getAttribute('data-resolve-count');
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect(page.getByLabel('Canvas zoom', { exact: true })).not.toHaveText('100%');
    await setCanvasViewMenu(page);
    await page.getByRole('button', { name: 'Fit width', exact: true }).click();
    await setCanvasViewMenu(page,false);
    await expect(page.getByLabel('Canvas zoom', { exact: true })).toHaveText('100%');
    const paper = page.locator('.invoice-paper svg').first();
    await paper.scrollIntoViewIfNeeded();
    const before = await paper.boundingBox();
    if (!before)
        throw new Error('No invoice page');
    const pivot = { x: Math.round(before.x + before.width * .4), y: Math.round(before.y + before.height * .3) }, ratio = { x: (Math.round(before.x + before.width * .4) - before.x) / before.width, y: (Math.round(before.y + before.height * .3) - before.y) / before.height };
    await page.mouse.move(pivot.x, pivot.y);
    await page.keyboard.down('Alt');
    await page.mouse.wheel(0, -160);
    await page.keyboard.up('Alt');
    await expect.poll(async () => ((await paper.boundingBox())?.width ?? 0)).toBeGreaterThan(before.width);
    const after = await paper.boundingBox();
    expect(after!.x + after!.width * ratio.x).toBeCloseTo(pivot.x, 0);
    expect(after!.y + after!.height * ratio.y).toBeCloseTo(pivot.y, 0);
    const viewport = page.getByRole('region', { name: 'Document canvas viewport' });
    await viewport.focus();
    await page.keyboard.down('Space');
    await page.mouse.move(pivot.x, pivot.y);
    await page.mouse.down();
    await page.mouse.move(pivot.x + 20, pivot.y + 15, { steps: 10 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    const panned = await paper.boundingBox();
    expect(panned!.x - after!.x).toBeCloseTo(20, 0);
    await setCanvasViewMenu(page);
    await page.getByRole('button', { name: 'Fit width', exact: true }).click();
    await setCanvasViewMenu(page,false);
    await page.getByRole('button', { name: 'Pan', exact: true }).click();
    await page.getByRole('button', { name: 'Pan', exact: true }).click();
    expect(await page.locator('.invoice-paper-stack').getAttribute('data-resolve-count')).toBe(counter);
    await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally');
    await page.getByRole('button',{name:'Select section seller',exact:true}).click();await page.getByRole('button',{name:'Bold',exact:true}).click();await page.getByRole('button',{name:'Italic',exact:true}).click();await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally');await expect(page.locator('.invoice-preview-note')).not.toContainText('Updating');
    await page.evaluate(async () => { const registration = await navigator.serviceWorker.ready; if (!registration.active)
        throw new Error('Worker inactive'); if (!navigator.serviceWorker.controller)
        await new Promise<void>(resolve => navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true })); });
    const address = page.url();
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally');
    expect(page.url()).toBe(address);
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export PDF', exact: true }).click();
    const download = await downloading, path = await download.path();
    if (!path)
        throw new Error('No PDF');
    const task = getDocument({ data: new Uint8Array(await readFile(path)), useSystemFonts: false });
    try {
        const pdf = await task.promise;
        let text = '';
        for (let n = 1; n <= pdf.numPages; n++)
            text += (await (await pdf.getPage(n)).getTextContent()).items.filter(item => 'str' in item).map(item => item.str).join(' ');
        expect(text).toContain('Frame Seller Updated');
        expect(text).toContain('Frame Client');
        expect(text).toContain('$123.45');
        expect((await pdf.getPage(1)).view[2]).toBeCloseTo(210 * 72 / 25.4, 4);
    }
    finally {
        await task.destroy();
    }
});
