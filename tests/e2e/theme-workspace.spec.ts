import {test,expect,type Page} from '@playwright/test'
import {setCanvasViewMenu} from '../helpers/canvas-view'

async function panel(page:Page,name:'Add'|'Design'|'Properties',expand=false){
 const nav=page.getByRole('navigation',{name:'Design panels'})
 if(await nav.isVisible()){const button=nav.getByRole('button',{name,exact:true});if(await button.getAttribute('aria-pressed')!=='true')await button.click();if(expand)await page.getByRole('button',{name:'Expand panel',exact:true}).click()}
}
const viewMenu=setCanvasViewMenu

test('system theme, explicit preference, route/reload persistence and independent document paint',async({page})=>{
 await page.emulateMedia({colorScheme:'dark'});await page.goto('/');await expect(page.locator('html')).toHaveAttribute('data-theme','dark');await page.screenshot({path:'artifacts/milestone-3e1/theme-dark-landing.png'});await page.getByRole('button',{name:'Switch to light theme',exact:true}).click();await page.reload();await expect(page.locator('html')).toHaveAttribute('data-theme','light');await page.screenshot({path:'artifacts/milestone-3e1/theme-light-landing.png'});await page.goto('/app/templates/new?starter=editorial');await page.getByRole('button',{name:'Create local template'}).click();await expect(page.locator('.studio-preview-status')).not.toContainText('Updating');const svg=page.locator('.studio-paper svg').first(),paint=await svg.innerHTML(),count=await page.locator('.studio-paper-stack').getAttribute('data-resolve-count');await page.getByRole('button',{name:'Switch to dark theme',exact:true}).first().click();expect(await svg.innerHTML()).toBe(paint);expect(await page.locator('.studio-paper-stack').getAttribute('data-resolve-count')).toBe(count);await page.reload();await expect(page.locator('html')).toHaveAttribute('data-theme','dark')
})
test('fullscreen retains complete tools, dialogs and independent focus mode at responsive widths',async({page})=>{
 test.setTimeout(180000);await page.goto('/app/templates/new?starter=editorial');await page.getByRole('button',{name:'Create local template'}).click();await expect(page.locator('.studio-preview-status')).not.toContainText('Updating')
 for(const baseWidth of [390,768,1024,1440])for(const zoom of [1,2])for(const theme of ['light','dark']){
  await page.setViewportSize({width:Math.floor(baseWidth/zoom),height:Math.floor(900/zoom)});const target=page.getByRole('button',{name:`Switch to ${theme} theme`,exact:true});if(await target.first().isVisible())await target.first().click();await page.locator('.workspace-fullscreen-control').click();await expect(page.locator('.workspace-fullscreen-control')).toHaveAttribute('aria-label','Exit fullscreen');expect(await page.evaluate(()=>document.fullscreenElement?.classList.contains('template-studio'))).toBe(true)
  await panel(page,'Properties');await expect(page.getByRole('region',{name:'Design properties'})).toBeVisible()
  await panel(page,'Add');await expect(page.getByRole('region',{name:'Element library'})).toBeVisible()
  if(zoom===1&&(baseWidth===390||baseWidth===1440)){await page.getByRole('button',{name:'Fit page',exact:true}).click();await page.screenshot({path:'artifacts/milestone-3e1/theme-'+theme+'-fullscreen-'+baseWidth+'.png'})}
  const nav=page.getByRole('navigation',{name:'Design panels'});if(await nav.isVisible()){await panel(page,'Design');await page.getByRole('button',{name:'Expand panel',exact:true}).click()}
  await page.getByRole('button',{name:'Save as template',exact:true}).click();await expect(page.getByRole('alertdialog')).toBeVisible();await page.keyboard.press('Escape')
  if(await page.getByRole('button',{name:'Close Design settings',exact:true}).isVisible())await page.getByRole('button',{name:'Close Design settings',exact:true}).click()
  await viewMenu(page);await page.getByRole('button',{name:'Distraction-free',exact:true}).click()
  await expect(page.getByRole('button',{name:'Exit distraction-free',exact:true})).toBeVisible();await viewMenu(page);await page.getByRole('button',{name:'Exit distraction-free',exact:true}).click()
  expect(await page.evaluate(()=>!!document.fullscreenElement)).toBe(true);await viewMenu(page,false)
  await panel(page,'Properties');await expect(page.getByRole('region',{name:'Design properties'})).toBeVisible()
  await page.locator('.workspace-fullscreen-control').click();await expect.poll(()=>page.evaluate(()=>document.fullscreenElement===null)).toBe(true);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
 }
})

test('workspace transitions retain unapplied edits, selection and zoom without remounting',async({page})=>{
 await page.goto('/app/templates/new?starter=blank');await page.getByRole('button',{name:'Create local template'}).click();await page.getByRole('button',{name:'Add Ellipse',exact:true}).click();await expect(page.locator('.studio-preview-status')).not.toContainText('Updating')
 await page.getByRole('button',{name:'Zoom in',exact:true}).click();const zoom=await page.getByLabel('Canvas zoom',{exact:true}).textContent();await page.getByLabel('X offset (mm)',{exact:true}).fill('')
 const camera=page.locator('.canvas-camera'),workspaceFullscreen=page.locator('.workspace-fullscreen-control'),canvasFullscreen=page.locator('.canvas-fullscreen-control')
 await camera.evaluate(node=>{node.scrollTop=100});const scroll=await camera.evaluate(node=>node.scrollTop);expect(scroll).toBeGreaterThan(0)
 // Normal workspace fullscreen belongs to its header. The canvas copy is visible in distraction-free mode.
 await workspaceFullscreen.click();await expect(workspaceFullscreen).toHaveAttribute('aria-label','Exit fullscreen')
 await expect(page.getByLabel('X offset (mm)',{exact:true})).toHaveValue('');await expect(page.getByRole('button',{name:'Select Ellipse',exact:true})).toHaveAttribute('aria-pressed','true');expect(await page.getByLabel('Canvas zoom',{exact:true}).textContent()).toBe(zoom)
 await workspaceFullscreen.click();await expect(page.getByLabel('X offset (mm)',{exact:true})).toHaveValue('');expect(await page.getByLabel('Canvas zoom',{exact:true}).textContent()).toBe(zoom);expect(await camera.evaluate(node=>node.scrollTop)).toBe(scroll)
 await viewMenu(page);await page.getByRole('button',{name:'Distraction-free',exact:true}).click();await viewMenu(page);await canvasFullscreen.click();await expect(canvasFullscreen).toHaveText('Exit fullscreen');await expect(canvasFullscreen).toBeVisible()
 await viewMenu(page);await canvasFullscreen.click();await expect.poll(()=>page.evaluate(()=>document.fullscreenElement===null)).toBe(true)
 await viewMenu(page);await expect(page.getByRole('button',{name:'Exit distraction-free',exact:true})).toBeVisible();await page.getByRole('button',{name:'Exit distraction-free',exact:true}).click();await expect(page.getByLabel('X offset (mm)',{exact:true})).toHaveValue('')
})


test('invoice fullscreen retains Content, Design and Preview controls in both themes',async({page})=>{
 test.setTimeout(120000);await page.goto('/app/invoices/new');await page.getByRole('button',{name:'Create local draft',exact:true}).click();await page.getByLabel('Seller name').fill('Theme test seller');await page.getByLabel('Client name').fill('Theme test client');await page.getByLabel('Due date').fill('2026-12-20');await page.getByRole('button',{name:'Add line item',exact:true}).click();await page.getByLabel('Description 1').fill('Theme compatibility');await page.getByLabel('Unit price 1').fill('25');await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally');
 for(const width of [390,768,1024,1440])for(const theme of ['light','dark']){
  await page.setViewportSize({width,height:800});const toggle=page.getByRole('button',{name:`Switch to ${theme} theme`,exact:true});if(await toggle.first().isVisible())await toggle.first().click();
  await page.getByRole('button',{name:'Fullscreen',exact:true}).click();await expect(page.getByRole('button',{name:'Exit fullscreen',exact:true})).toBeVisible();expect(await page.evaluate(()=>document.fullscreenElement?.classList.contains('invoice-editor'))).toBe(true);
  for(const mode of ['Content','Design','Preview']){await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:mode,exact:true}).click();await expect(page.locator('.invoice-paper svg').first()).toBeVisible();if(mode==='Content')await expect(page.getByLabel('Seller name')).toHaveValue('Theme test seller');if(mode==='Design'){await panel(page,'Properties');await expect(page.getByRole('region',{name:'Design properties'})).toBeVisible()}if(mode==='Preview')await expect(page.getByRole('form',{name:'Invoice content'})).toBeHidden();}
  await page.getByRole('button',{name:'Exit fullscreen',exact:true}).click();await expect.poll(()=>page.evaluate(()=>document.fullscreenElement===null)).toBe(true);await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally');
 }
})
