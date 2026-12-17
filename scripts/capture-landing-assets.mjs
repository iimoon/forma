/* global document -- used only inside Playwright's browser callback */
import{chromium}from'playwright';import{mkdir,writeFile}from'node:fs/promises';
await mkdir('src/features/landing/assets',{recursive:true});const browser=await chromium.launch();
for(const starter of ['atelier','editorial','retainer']){
 const context=await browser.newContext({viewport:{width:1440,height:1000},serviceWorkers:'block'}),page=await context.newPage();
 await page.goto(`http://127.0.0.1:4194/app/templates/new?starter=${starter}`);await page.getByRole('button',{name:'Create local template',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.studio-paper svg')&&!document.querySelector('.studio-preview-status')?.textContent?.includes('Updating'));
 const svg=await page.locator('.studio-paper svg').first().evaluate(node=>{const copy=node.cloneNode(true);copy.querySelectorAll('.canvas-interaction,.canvas-layout-aids').forEach(node=>node.remove());copy.setAttribute('aria-hidden','true');copy.removeAttribute('role');copy.removeAttribute('aria-label');return copy.outerHTML});await writeFile(`src/features/landing/assets/${starter}.svg`,svg);console.log(starter,svg.length);await context.close();
}
await browser.close();
