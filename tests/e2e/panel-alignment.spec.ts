import {expect,test,type Locator} from '@playwright/test'
test.use({hasTouch:true,serviceWorkers:'block'})
for(const theme of ['light','dark']as const)test(`desktop typography icons centered ${theme}`,async({page},info)=>{
 await page.setViewportSize({width:1440,height:1000});await page.emulateMedia({colorScheme:theme})
 await page.goto('/app/templates/new?starter=forma-classic');await page.getByRole('button',{name:'Create local template',exact:true}).click()
 await page.getByRole('button',{name:'Page & typography',exact:true}).click()
 const controls=page.getByRole('group',{name:'Font style',exact:true})
 await controls.scrollIntoViewIfNeeded()
 for(const name of ['Bold','Italic']){
  const button=controls.getByRole('button',{name,exact:true}),bounds=await box(button),icon=await box(button.locator('svg'))
  expect(Math.abs(bounds.x+bounds.width/2-icon.x-icon.width/2)).toBeLessThan(1)
  expect(Math.abs(bounds.y+bounds.height/2-icon.y-icon.height/2)).toBeLessThan(1)
  await button.click();await expect(button).toHaveAttribute('aria-pressed','true')
 }
 await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
 await controls.screenshot({path:info.outputPath(`desktop-font-${theme}.png`)})
})
async function box(target:Locator){const value=await target.boundingBox();if(!value)throw Error('Missing panel geometry');return value}
async function aligned(panel:Locator){
 const heading=panel.locator('.mobile-panel-heading'),title=await box(heading.locator('h2')),controls=heading.locator('button')
 for(let i=0;i<2;i++){
  const control=await box(controls.nth(i)),icon=await box(controls.nth(i).locator('svg'))
  expect(control.width).toBeCloseTo(44,1);expect(control.height).toBeCloseTo(44,1)
  expect(Math.abs(title.y+title.height/2-icon.y-icon.height/2)).toBeLessThan(1)
 }
 const body=panel.locator('.mobile-panel-body'),content=body.locator(':scope > :is(.studio-layers,.studio-properties)')
 expect((await box(content)).x).toBeCloseTo(title.x,1)
 const bounds=await box(panel);expect(title.x-bounds.x).toBeGreaterThanOrEqual(15)
}
for(const width of [320,390])for(const theme of ['light','dark']as const)test(`mobile panel alignment ${width}px ${theme}`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.emulateMedia({colorScheme:theme})
 await page.goto('/app/invoices/new');await page.getByRole('button',{name:'Create local draft',exact:true}).click()
 await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:'Design',exact:true}).click()
 const nav=page.getByRole('navigation',{name:'Design panels'})
 for(const name of ['Add','Layers','Design','Properties']){
  const trigger=nav.getByRole('button',{name,exact:true});await trigger.click()
  const compact=page.locator('.mobile-panel-slot[data-open=true]');await aligned(compact)
  await compact.getByRole('button',{name:'Expand panel',exact:true}).click()
  const expanded=page.getByRole('dialog');await aligned(expanded)
  await expanded.getByRole('button',{name:'Reduce panel',exact:true}).click();await aligned(compact)
  await compact.getByRole('button',{name:/^Close /}).click();await expect(trigger).toBeFocused()
 }
 await nav.getByRole('button',{name:'Design',exact:true}).click();await page.getByRole('button',{name:'Page & typography',exact:true}).click()
 await page.getByRole('button',{name:'Expand panel',exact:true}).click()
 const sheet=page.getByRole('dialog'),styles=sheet.getByRole('group',{name:'Font style',exact:true})
 for(const control of [sheet.getByRole('button',{name:'Choose paper color',exact:true}),styles.getByRole('button',{name:'Bold',exact:true}),styles.getByRole('button',{name:'Italic',exact:true})]){
  await control.scrollIntoViewIfNeeded();const bounds=await box(control);expect(bounds.width).toBeGreaterThanOrEqual(43.9);expect(bounds.height).toBeGreaterThanOrEqual(43.9)
 }
 const input=sheet.getByLabel('Paper color',{exact:true});await input.scrollIntoViewIfNeeded()
 const swatch=await box(sheet.getByRole('button',{name:'Choose paper color',exact:true})),field=await box(input)
 expect(Math.abs(swatch.y+swatch.height/2-field.y-field.height/2)).toBeLessThan(1)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false)
})
