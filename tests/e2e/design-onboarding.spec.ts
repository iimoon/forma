import {AxeBuilder} from '@axe-core/playwright'
import {expect,test,type Page} from '@playwright/test'
import {setCanvasViewMenu} from '../helpers/canvas-view'
test.use({storageState:{cookies:[],origins:[]},serviceWorkers:'block'})
test.beforeEach(async({page})=>{await page.addInitScript(()=>{const tracker={writes:0};Object.assign(window,{onboardingWrites:tracker});for(const method of ['put','add','delete','clear']as const){const original=IDBObjectStore.prototype[method];Object.defineProperty(IDBObjectStore.prototype,method,{value:function(this:IDBObjectStore,...args:unknown[]){tracker.writes++;return Reflect.apply(original,this,args)},configurable:true})}})})
async function writes(page:Page){return page.evaluate(()=>(window as Window&{onboardingWrites?:{writes:number}}).onboardingWrites?.writes)}
async function create(page:Page){await page.goto('/app/templates/new?starter=atelier');await page.evaluate(()=>document.fonts.ready);await page.getByRole('button',{name:'Create local template',exact:true}).click();await expect(page).toHaveURL(/templates\/[^/]+\/edit$/);await expect(page.locator('.design-tour-card')).toBeVisible();await expect(page.locator('.studio-save-status')).toHaveText('Saved locally');await expect(page.locator('.studio-preview-status')).not.toContainText('Updating')}
async function records(page:Page){return page.evaluate(async()=>{const result:Record<string,unknown>={};for(const info of await indexedDB.databases()){if(!info.name)continue;const db=await new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open(info.name!);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});try{for(const name of db.objectStoreNames)result[info.name+name]=await new Promise((resolve,reject)=>{const r=db.transaction(name).objectStore(name).getAll();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)})}finally{db.close()}}return JSON.stringify(result)})}
async function preference(page:Page){return page.evaluate(()=>JSON.parse(localStorage.getItem('forma:onboarding:design:v1')??'null'))}
for(const width of [1440,390])for(const theme of ['light','dark']as const)test.describe(`${width} ${theme}`,()=>{
 test.use({viewport:{width,height:900},hasTouch:width===390,colorScheme:theme})
 test('first access, complete tour, repeat access and replay preserve document',async({page,browserName},info)=>{
  await create(page);const card=page.locator('.design-tour-card'),before=await records(page),writeCount=await writes(page),counter=page.locator('.studio-paper-stack'),resolves=await counter.getAttribute('data-resolve-count');let downloads=0;page.on('download',()=>downloads++)
  for(let step=0;step<7;step++){
   await expect(card.getByRole('status').first()).toHaveText(`Step ${step+1} of 7`)
   await expect.poll(async()=>{const box=await card.boundingBox();return !!box&&box.x>=0&&box.y>=0&&box.x+box.width<=width+1&&box.y+box.height<=901}).toBe(true)
   await expect(page.locator('.design-tour-spotlight')).toBeVisible()
   await expect.poll(async()=>{const a=await card.boundingBox(),b=await page.locator('.design-tour-spotlight').boundingBox();return !!a&&!!b&&(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y)}).toBe(true)
   for(const button of await card.getByRole('button').all()){const box=await button.boundingBox();expect(box?.height).toBeGreaterThanOrEqual(44)}
   if(step===1){await card.getByRole('button',{name:'Back',exact:true}).click();await expect(card.getByRole('status').first()).toHaveText('Step 1 of 7');await page.keyboard.press('ArrowRight')}
   if(step===3){await page.keyboard.press('Tab');expect(await card.evaluate(node=>node.contains(document.activeElement))).toBe(true);if(browserName!=='firefox'){const a11y=await new AxeBuilder({page}).include('.design-tour-card').analyze();expect(a11y.violations).toEqual([])}}
   if([0,3,6].includes(step))await page.screenshot({path:info.outputPath(`onboarding-${width}-${theme}-${step}.png`)})
   const button=card.getByRole('button',{name:step===6?'Done':'Next',exact:true});if(width===390)await button.tap();else await button.click()
  }
  await expect(card).toHaveCount(0);await expect.poll(()=>page.evaluate(()=>document.activeElement!==document.body&&!document.activeElement?.closest('.design-tour-card'))).toBe(true);expect(await preference(page)).toEqual({version:1,status:'completed'});await page.waitForTimeout(1000);expect(await records(page)).toBe(before);expect(await writes(page)).toBe(writeCount);expect(await counter.getAttribute('data-resolve-count')).toBe(resolves);expect(downloads).toBe(0)
  await page.reload();await expect(page.locator('.studio-save-status')).toHaveText('Saved locally');await expect(card).toHaveCount(0)
  if(width===390){await page.locator('.canvas-view-menu>summary').click();await page.getByRole('button',{name:'Design walkthrough',exact:true}).click()}else await page.getByRole('button',{name:'Design help',exact:true}).click()
  await expect(card).toBeVisible();await card.getByRole('button',{name:'Skip',exact:true}).click();await expect(card).toHaveCount(0);expect(await preference(page)).toEqual({version:1,status:'skipped'});await expect.poll(()=>page.evaluate(()=>document.activeElement?.hasAttribute('data-design-help'))).toBe(true)
 })
})
test.describe('mobile replay entry point',()=>{
 test.use({viewport:{width:390,height:844},hasTouch:true})
 test('Design settings replays completed and dismissed onboarding without changing the invoice',async({page})=>{
  await page.goto('/app/invoices/new');await page.getByRole('button',{name:'Create local draft',exact:true}).click()
  await page.getByLabel('Seller name').fill('Synthetic replay studio');await page.getByLabel('Client name').fill('Synthetic replay client');await page.getByLabel('Due date').fill('2026-12-20')
  await page.getByRole('button',{name:'Add line item',exact:true}).click();await page.getByLabel('Description 1').fill('Replay check');await page.getByLabel('Unit price 1').fill('10')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:'Design',exact:true}).click()
  const card=page.locator('.design-tour-card'),inspector=page.locator('.design-inspector')
  for(let step=0;step<7;step++)await card.getByRole('button',{name:step===6?'Done':'Next',exact:true}).click()
  await expect(inspector).toHaveAttribute('data-onboarding-active','false')
  expect(await preference(page)).toEqual({version:1,status:'completed'})
  const panels=page.getByRole('navigation',{name:'Design panels'})
  await panels.getByRole('button',{name:'Layers',exact:true}).click()
  await page.locator('.studio-section-list button[aria-pressed]').first().click()
  await panels.getByRole('button',{name:'Properties',exact:true}).click()
  await page.getByRole('button',{name:'Zoom in',exact:true}).click()
  const view=()=>page.evaluate(async()=>{
   await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
   return {selected:Array.from(document.querySelectorAll('[data-selection][aria-pressed=true]')).map(node=>node.getAttribute('data-selection')),camera:Array.from(document.querySelectorAll('.canvas-camera-content')).map(node=>getComputedStyle(node).transform),scroll:Array.from(document.querySelectorAll('.canvas-camera')).map(node=>[node.scrollLeft,node.scrollTop])}
  })
  const before=await records(page),writeCount=await writes(page)
  expect((await view()).selected.length).toBeGreaterThan(0)
  for(const status of ['completed','dismissed']){
   expect((await preference(page))?.status).toBe(status)
   await panels.getByRole('button',{name:'Design',exact:true}).click()
   const replay=page.getByRole('button',{name:'Replay onboarding',exact:true})
   const box=await replay.boundingBox();expect(box?.height).toBeGreaterThanOrEqual(44)
   const savedView=await view()
   await replay.tap();await expect(card.getByRole('status').first()).toHaveText('Step 1 of 7')
   await card.getByRole('button',{name:'Dismiss Design walkthrough',exact:true}).tap()
   await expect(inspector).toHaveAttribute('data-onboarding-active','false')
   await expect.poll(view).toEqual(savedView)
   await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
   expect(await records(page)).toBe(before);expect(await writes(page)).toBe(writeCount)
   await expect(replay).toBeFocused()
   await panels.getByRole('button',{name:'Design',exact:true}).click()
  }
 })
 test('Design settings replay remains available for an incomplete invoice',async({page})=>{
  await page.goto('/app/invoices/new');await page.getByRole('button',{name:'Create local draft',exact:true}).click()
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:'Design',exact:true}).click()
  const card=page.locator('.design-tour-card'),inspector=page.locator('.design-inspector')
  for(let step=0;step<7;step++)await card.getByRole('button',{name:step===6?'Done':'Next',exact:true}).click()
  await expect(inspector).toHaveAttribute('data-onboarding-active','false')
  const before=await records(page),writeCount=await writes(page)
  for(const status of ['completed','dismissed']){
   expect((await preference(page))?.status).toBe(status)
   await page.getByRole('navigation',{name:'Design panels'}).getByRole('button',{name:'Design',exact:true}).click()
   const replay=page.getByRole('button',{name:'Replay onboarding',exact:true})
   const box=await replay.boundingBox();expect(box?.height).toBeGreaterThanOrEqual(44)
   await replay.tap();await expect(card.getByRole('status').first()).toHaveText('Step 1 of 7')
   await card.getByRole('button',{name:'Dismiss Design walkthrough',exact:true}).tap()
   await expect(inspector).toHaveAttribute('data-onboarding-active','false')
   expect(await records(page)).toBe(before);expect(await writes(page)).toBe(writeCount)
   await expect(replay).toBeFocused()
   await page.getByRole('navigation',{name:'Design panels'}).getByRole('button',{name:'Design',exact:true}).click()
  }
 })
})

test('missing targets, small viewport, reduced motion, dismissal and offline replay',async({page,context})=>{
 await page.setViewportSize({width:390,height:430});await page.emulateMedia({reducedMotion:'reduce'});await create(page);const card=page.locator('.design-tour-card')
 await card.getByRole('button',{name:'Next',exact:true}).click();await page.locator('.canvas-camera-toolbar').evaluate(node=>node.remove());await card.getByRole('button',{name:'Next',exact:true}).click();await expect(card.getByText('This control', {exact:false})).toBeVisible()
 const next=card.getByRole('button',{name:'Next',exact:true});const box=await next.boundingBox();expect(box!.y+box!.height).toBeLessThanOrEqual(430);await next.click();await page.keyboard.press('Escape');await expect(card).toHaveCount(0);expect(await preference(page)).toEqual({version:1,status:'dismissed'})
 await context.setOffline(true);await page.getByRole('navigation',{name:'Design panels'}).getByRole('button',{name:'Design',exact:true}).click();await page.getByRole('button',{name:'Replay onboarding',exact:true}).click();await expect(card).toBeVisible();await card.getByRole('button',{name:'Dismiss Design walkthrough',exact:true}).click();await expect(card).toHaveCount(0)
})

test('invoice first Design access, read-only preview and export targets',async({page})=>{
 await page.goto('/app/invoices/new');await page.getByRole('button',{name:'Create local draft',exact:true}).click();await expect(page.locator('.design-tour-card')).toHaveCount(0)
 await page.getByLabel('Seller name').fill('Synthetic onboarding');await page.getByLabel('Client name').fill('Synthetic client');await page.getByLabel('Due date').fill('2026-12-20');await page.getByRole('button',{name:'Add line item',exact:true}).click();await page.getByLabel('Description 1').fill('Design guide check');await page.getByLabel('Unit price 1').fill('10');await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
 await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:'Design',exact:true}).click();const card=page.locator('.design-tour-card');await expect(card).toBeVisible();const before=await records(page),writeCount=await writes(page)
 for(let i=0;i<5;i++)await card.getByRole('button',{name:'Next',exact:true}).click();await expect(card).toContainText('Preview is read-only');await card.getByRole('button',{name:'Next',exact:true}).click();await expect(card).toContainText('Export PDF');await page.keyboard.press('Delete');await page.keyboard.press('Control+z');await card.getByRole('button',{name:'Done',exact:true}).click();await page.waitForTimeout(1000);expect(await records(page)).toBe(before);expect(await writes(page)).toBe(writeCount);await expect(page.locator('.invoice-editor')).toHaveAttribute('data-view','design')
})

test('hybrid guidance and live viewport changes retain reachable navigation',async({page})=>{
 await create(page);const card=page.locator('.design-tour-card');await page.keyboard.press('ArrowRight');await expect(card).toContainText('Click a block')
 await page.evaluate(()=>window.dispatchEvent(new PointerEvent('pointerdown',{pointerId:99,pointerType:'touch'})));await page.evaluate(()=>window.dispatchEvent(new PointerEvent('pointerup',{pointerId:99,pointerType:'touch'})));await expect(card).toContainText('Tap once')
 await page.setViewportSize({width:320,height:540});await expect.poll(async()=>{const box=await card.boundingBox();return !!box&&box.x>=0&&box.y>=0&&box.x+box.width<=320&&box.y+box.height<=540}).toBe(true)
 await page.keyboard.press('Escape');await expect(card).toHaveCount(0)
})
test('fullscreen replay stays inside workspace and Escape restores its invoker',async({page,browserName})=>{
 test.skip(browserName!=='chromium','Existing native Firefox fullscreen gate remains open; exercise Chromium portal containment here.')
 await create(page);const card=page.locator('.design-tour-card');await card.getByRole('button',{name:'Skip',exact:true}).click();await expect(page.locator('.design-inspector')).toHaveAttribute('data-onboarding-active','false');await setCanvasViewMenu(page,false);await page.locator('.workspace-fullscreen-control').click();await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true)
 const invoker=page.getByRole('button',{name:'Design help',exact:true});await invoker.click();await expect(card).toBeVisible();expect(await card.evaluate(node=>document.fullscreenElement?.contains(node))).toBe(true);await page.keyboard.press('Escape');await expect(card).toHaveCount(0);await expect(invoker).toBeFocused();expect(await page.evaluate(()=>!!document.fullscreenElement)).toBe(true);await expect(page.locator('.design-inspector')).toHaveAttribute('data-onboarding-active','false');await setCanvasViewMenu(page,false);await page.locator('.workspace-fullscreen-control').click()
})

test.describe('installed offline first use',()=>{
 test.use({serviceWorkers:'allow'})
 test('first Design access uses precached code without a connection',async({page,context})=>{
  await page.goto('/app');await page.evaluate(()=>navigator.serviceWorker.ready);await page.reload();await expect.poll(()=>page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);await context.setOffline(true);await create(page);await page.locator('.design-tour-card').getByRole('button',{name:'Skip',exact:true}).click();await expect(page.locator('.design-tour-card')).toHaveCount(0);await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
 })
})
