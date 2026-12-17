import {test,expect} from '@playwright/test'
test('text frame resizing keeps native glyph size while dragging and uses measured wrapping on release',async({page})=>{
  await page.goto('/app/templates/new?starter=blank');await page.getByRole('button',{name:'Create local template',exact:true}).click()
  await page.getByRole('region',{name:'Element library'}).locator('summary').filter({hasText:/^Text$/}).click();await page.getByRole('button',{name:'Add Body text',exact:true}).click();await expect(page.locator('.studio-preview-status')).not.toContainText('Updating')
  const resize=page.getByRole('button',{name:'Resize Body text',exact:true});await resize.scrollIntoViewIfNeeded();const box=await resize.boundingBox();if(!box)throw new Error('No text resize corner')
  await page.keyboard.down('Alt');await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+25,box.y+5,{steps:15})
  const paint=page.locator('[data-transient-placement=gesture]');await expect(paint).toBeVisible();expect(await paint.getAttribute('transform')).not.toContain('scale(');await page.mouse.up();await page.keyboard.up('Alt')
  await expect(page.locator('.studio-preview-status')).not.toContainText('Updating');await expect(page.getByLabel('Type size (pt)',{exact:true})).toHaveValue('10')
})
