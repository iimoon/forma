import {test,expect} from '@playwright/test'
import {setCanvasViewMenu} from '../helpers/canvas-view'

test('View disclosure retains native Space activation without entering canvas pan mode',async({page})=>{
 await page.goto('/app/templates/new?starter=editorial');await page.getByRole('button',{name:'Create local template',exact:true}).click()
 const menu=page.locator('.canvas-view-menu'),summary=menu.locator(':scope > summary'),viewport=page.locator('.canvas-viewport')
 await expect(summary).toBeVisible();await summary.focus();await page.keyboard.down('Space')
 await expect(viewport).toHaveAttribute('data-pan','false');await page.keyboard.up('Space')
 await expect(menu).toHaveJSProperty('open',true);await expect(summary).toBeFocused()
 await page.keyboard.press('Escape');await expect(menu).toHaveJSProperty('open',false);await expect(summary).toBeFocused()
})
test('multipage native scrolling returns to the first page after scrolling and transformed zoom/pan',async({page})=>{
 await page.goto('/app/templates/new?starter=editorial');await page.getByRole('button',{name:'Create local template'}).click();await page.getByRole('combobox',{name:'Sample length',exact:true}).selectOption('200');await expect(page.locator('.studio-preview-status')).not.toContainText('Updating')
 const camera=page.locator('.canvas-camera');await camera.scrollIntoViewIfNeeded()
 for(const mode of ['Fit width','Fit page']){
  if(mode==='Fit width')await setCanvasViewMenu(page)
  await page.getByRole('button',{name:mode,exact:true}).click()
  await setCanvasViewMenu(page,false)
  for(const zoom of [false,true]){
   if(zoom){await page.getByRole('button',{name:'Zoom in',exact:true}).click();await page.getByRole('button',{name:'Zoom in',exact:true}).click()}
   await camera.hover();await page.mouse.wheel(0,1200);await expect.poll(()=>camera.evaluate(node=>node.scrollTop)).toBeGreaterThan(0)
   await page.mouse.wheel(0,-20000);await expect.poll(()=>camera.evaluate(node=>node.scrollTop)).toBe(0)
   await page.mouse.wheel(0,-20000);const first=await page.locator('.studio-paper svg').first().boundingBox(),bounds=await camera.boundingBox();expect(first!.y+first!.height).toBeGreaterThan(bounds!.y);expect(first!.y).toBeGreaterThanOrEqual(bounds!.y-2)
  }
 }
})
test('fullscreen and distraction-free views preserve history and provide keyboard exit and restored focus',async({page})=>{
 await page.goto('/app/templates/new?starter=blank');await page.getByRole('button',{name:'Create local template'}).click();await page.getByRole('button',{name:'Add Ellipse',exact:true}).click();await expect(page.locator('.studio-preview-status')).not.toContainText('Updating')
 const count=await page.locator('.studio-paper-stack').getAttribute('data-resolve-count')
 const menu=await setCanvasViewMenu(page),summary=menu.locator(':scope > summary'),viewport=page.locator('.canvas-viewport')
 await page.getByRole('button',{name:'Distraction-free',exact:true}).click();await expect(viewport).toHaveAttribute('data-immersive','true')
 await page.keyboard.press('Escape');await expect(menu).toHaveJSProperty('open',false);await expect(summary).toBeFocused();await expect(viewport).toHaveAttribute('data-immersive','true')
 await page.keyboard.press('Escape');await expect(viewport).toHaveAttribute('data-immersive','false');await expect(summary).toBeFocused()
 await page.locator('.workspace-fullscreen-control').click();await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true);for(let n=0;n<20;n++){await page.keyboard.press('Tab');expect(await page.evaluate(()=>!!document.activeElement?.closest('.template-studio'))).toBe(true)};await page.getByRole('button',{name:'Select Ellipse',exact:true}).click({button:'right'});await expect(page.getByRole('menu',{name:'Canvas actions'})).toBeVisible();await page.getByRole('menuitem',{name:/^Copy/}).click();await setCanvasViewMenu(page,false);await page.locator('.workspace-fullscreen-control').click();await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(false)
 expect(await page.locator('.studio-paper-stack').getAttribute('data-resolve-count')).toBe(count);await expect(page.getByRole('button',{name:'Undo design change',exact:true})).toBeEnabled()
})
test('genuine bold italic section styles persist independently with shared SVG faces',async({page})=>{
 await page.goto('/app/templates/new?starter=editorial');await page.getByRole('button',{name:'Create local template'}).click();await page.getByRole('button',{name:'Seller',exact:true}).click();await page.getByRole('button',{name:'Bold',exact:true}).click();await page.getByRole('button',{name:'Italic',exact:true}).click();await expect(page.locator('.studio-preview-status')).not.toContainText('Updating');await expect(page.locator('.studio-paper text[font-family="noto-sans-latin-bold-italic"]').first()).toBeVisible();await expect(page.locator('.studio-save-status')).toHaveText('Saved locally');await page.reload();await page.getByRole('button',{name:'Seller',exact:true}).click();await expect(page.getByRole('button',{name:'Bold',exact:true})).toHaveAttribute('aria-pressed','true');await expect(page.getByRole('button',{name:'Italic',exact:true})).toHaveAttribute('aria-pressed','true')
})
