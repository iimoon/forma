import {expect,test} from '@playwright/test'
import {mkdir,writeFile} from 'node:fs/promises'

test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true})
test('native color scroll lane scrolls without selecting color and fullscreen keeps Apply visible',async({page,context})=>{
  await page.addInitScript(()=>Object.assign(window,{__FORMA_INTERACTION_TRACE__:[]}))
  await page.goto('/app/templates/new?starter=forma-classic')
  await page.getByRole('button',{name:'Create local template',exact:true}).tap()
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  await page.setViewportSize({width:390,height:430})
  await page.getByRole('button',{name:'Fullscreen',exact:true}).tap()
  await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true)
  await page.getByRole('navigation',{name:'Design panels'}).getByRole('button',{name:'Properties',exact:true}).tap()
  await page.getByRole('button',{name:'Choose paper color',exact:true}).tap()
  const sheet=page.getByRole('dialog',{name:'Paper color',exact:true}),scroll=sheet.locator('.color-editor-scroll')
  await expect(sheet).toBeVisible()
  expect(await sheet.evaluate(node=>document.fullscreenElement!.contains(node))).toBe(true)
  const input=sheet.getByLabel('Paper color HEX',{exact:true})
  await input.fill('#123456')
  await scroll.evaluate(node=>node.scrollTop=0)
  const picker=(await sheet.locator('.react-colorful').boundingBox())!,x=picker.x+picker.width+22,y=picker.y+60
  const client=await context.newCDPSession(page)
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]})
  for(let step=1;step<=5;step++){
    await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-step*12,id:1}]})
    await page.waitForTimeout(60) // deliberate scroll, not an unbounded synthetic fling
  }
  await page.waitForTimeout(150) // hold contact before lifting, ending the scroll gesture
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
  await expect.poll(()=>scroll.evaluate(node=>node.scrollTop)).toBeGreaterThan(20)
  await expect(input).toHaveValue('#123456')
  await expect(sheet.getByRole('button',{name:'Apply color',exact:true})).toBeInViewport({ratio:1})
  await expect(sheet.getByRole('button',{name:'Cancel color',exact:true})).toBeInViewport({ratio:1})
  const commands=()=>page.evaluate(()=>(window as Window&{__FORMA_INTERACTION_TRACE__?:Array<{event:string}>}).__FORMA_INTERACTION_TRACE__?.filter(value=>value.event==='command').length??0)
  expect(await commands()).toBe(0)
  await page.screenshot({path:'artifacts/milestone-7/color-scroll/fullscreen-short.png'})
  await sheet.getByRole('button',{name:'Apply color',exact:true}).tap()
  await expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  expect(await commands()).toBe(1)
  await expect(page.getByLabel('Paper color',{exact:true})).toHaveValue('#123456')
})
test('native touch movement owns the camera, projects, commits once and ignores taps and cancellation',async({page,context})=>{
  await page.addInitScript(()=>{
    const writes={count:0};Object.assign(window,{__FORMA_INTERACTION_TRACE__:[],androidWrites:writes})
    for(const method of ['add','put','delete','clear'] as const){const original=IDBObjectStore.prototype[method];Object.defineProperty(IDBObjectStore.prototype,method,{configurable:true,value:function(this:IDBObjectStore,...args:unknown[]){writes.count++;return Reflect.apply(original,this,args)}})}
  })
  await page.goto('/app/templates/new?starter=forma-classic')
  await page.getByRole('button',{name:'Create local template',exact:true}).click()
  const saved=()=>expect(page.locator('.studio-save-status')).toHaveText('Saved locally')
  await saved()
  await page.getByRole('button',{name:'Add',exact:true}).click()
  await page.getByRole('button',{name:'Add Rectangle',exact:true}).click()
  await saved()
  await expect(page.locator('.studio-preview-status')).not.toContainText('Updating')
  await page.locator('.canvas-view-menu>summary').click()
  await page.locator('.canvas-view-popover .canvas-aids-menu>summary').click()
  await page.locator('.canvas-view-popover').getByLabel('Snapping',{exact:true}).uncheck()
  await page.getByRole('button',{name:'Close view controls',exact:true}).click()
  const target=page.getByRole('button',{name:'Select Rectangle',exact:true})
  const client=await context.newCDPSession(page)
  const contact=async(type:'touchStart'|'touchMove'|'touchEnd'|'touchCancel',x?:number,y?:number)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:x===undefined?[]:[{x,y:y!,id:1}]})
  const receipts=()=>page.evaluate(()=>(window as Window&{__FORMA_INTERACTION_TRACE__?:Array<{event:string;[key:string]:unknown}>}).__FORMA_INTERACTION_TRACE__??[])
  const clear=()=>page.evaluate(()=>(window as Window&{__FORMA_INTERACTION_TRACE__?:unknown[]}).__FORMA_INTERACTION_TRACE__?.splice(0))
  const folder='artifacts/milestone-7/android-correction'
  await mkdir(folder,{recursive:true})
  for(const full of [false,true]){
    if(full){
      await page.getByRole('button',{name:'Fullscreen',exact:true}).click()
      await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true)
      await expect.poll(()=>page.locator('.template-studio').evaluate(node=>Math.round(node.getBoundingClientRect().top))).toBe(0)
      await page.getByRole('button',{name:'Fit page',exact:true}).click()
    }
    const box=(await target.boundingBox())!,x=box.x+box.width/2,y=box.y+box.height/2
    const geometry={x:await target.getAttribute('x'),y:await target.getAttribute('y')}
    const mmPerPixel=await target.evaluate(node=>210/(node as SVGElement).ownerSVGElement!.getBoundingClientRect().width)
    await clear()
    const transform=await page.locator('.canvas-camera-content').getAttribute('style')
    await contact('touchStart',x,y)
    for(let step=1;step<=6;step++){await contact('touchMove',x+step*5,y-step*3);await page.waitForTimeout(30)}
    await expect(page.locator('[data-transient-placement=gesture]')).toBeVisible()
    await expect(page.locator('.canvas-camera-content')).toHaveAttribute('style',transform!)
    // Pointer movement must not resolve or persist; only release may commit.
    expect((await receipts()).filter(value=>value.event==='command'||value.event==='persistence')).toEqual([])
    await page.screenshot({path:folder+`/after-${full?'fullscreen':'windowed'}-projection.png`})
    await contact('touchEnd')
    await saved()
    await expect(page.locator('.studio-preview-status')).not.toContainText('Updating')
    const after=(await target.boundingBox())!
    expect(after.x-box.x).toBeGreaterThan(20)
    expect(after.y-box.y).toBeLessThan(-10)
    expect(Number(await target.getAttribute('x'))).toBeCloseTo(Number(geometry.x)+30*mmPerPixel,2)
    expect(Number(await target.getAttribute('y'))).toBeCloseTo(Number(geometry.y)-18*mmPerPixel,2)
    const trace=await receipts()
    expect(trace.filter(value=>value.event==='command')).toHaveLength(1)
    expect(trace.filter(value=>value.event==='command')[0]).toMatchObject({kind:'transform-decoration',accepted:true})
    expect(trace.filter(value=>value.event==='persistence'&&value.status==='saving')).toHaveLength(1)
    const editing=trace.find(value=>value.event==='persistence'&&value.status==='editing')!
    const committed=trace.find(value=>value.event==='persistence'&&value.status==='saved')!
    expect(Number(committed.revision)).toBe(Number(editing.revision)+1)
    await writeFile(folder+`/movement-${full?'fullscreen':'windowed'}.json`,JSON.stringify(trace,null,2))
    // One undo must restore precisely the pre-gesture geometry.
    await page.getByRole('button',{name:'Undo design change',exact:true}).click()
    await saved()
    await expect(page.locator('.studio-preview-status')).not.toContainText('Updating')
    await expect(target).toHaveAttribute('x',geometry.x!)
    await expect(target).toHaveAttribute('y',geometry.y!)
  }
  for(const mode of ['tap','jitter','cancel'] as const){
    const box=(await target.boundingBox())!,x=box.x+box.width/2,y=box.y+box.height/2
    const writes=await page.evaluate(()=>(window as Window&{androidWrites?:{count:number}}).androidWrites?.count)
    await clear();await contact('touchStart',x,y)
    if(mode!=='tap')await contact('touchMove',x+(mode==='jitter'?2:25),y)
    await contact(mode==='cancel'?'touchCancel':'touchEnd')
    await page.waitForTimeout(650)
    expect((await receipts()).filter(value=>value.event==='command'||value.event==='persistence')).toEqual([])
    expect(await page.evaluate(()=>(window as Window&{androidWrites?:{count:number}}).androidWrites?.count)).toBe(writes)
    await saved()
  }
  await page.screenshot({path:folder+'/after-fullscreen.png'})
})

test('mobile invoice selection and native dragging keep header, viewport and camera stable',async({page,context})=>{
  await page.goto('/app/invoices/new')
  await page.getByRole('button',{name:'Create local draft',exact:true}).tap()
  await page.getByLabel('Seller name (required)',{exact:true}).fill('Synthetic Seller')
  await page.getByLabel('Client name (required)',{exact:true}).fill('Synthetic Client')
  await page.getByLabel('Due date (required)',{exact:true}).fill('2026-12-20')
  await page.getByRole('button',{name:'Add line item',exact:true}).tap()
  await page.getByLabel('Description 1 (required)',{exact:true}).fill('Synthetic item')
  await page.getByLabel('Unit price 1 (USD) (required)',{exact:true}).fill('100')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:'Design',exact:true}).tap()
  await page.getByRole('button',{name:'Add',exact:true}).tap()
  await page.getByRole('button',{name:'Add Rectangle',exact:true}).tap()
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  const target=page.getByRole('button',{name:'Select Rectangle',exact:true})
  const measure=()=>page.evaluate(()=>({scrollY,
    header:document.querySelector('.invoice-toolbar')!.getBoundingClientRect().height,
    cameraTop:document.querySelector('.canvas-camera')!.getBoundingClientRect().top,
    cameraHeight:document.querySelector('.canvas-camera')!.getBoundingClientRect().height,
    fullscreenButtonX:document.querySelector('.invoice-toolbar .workspace-fullscreen-control')!.getBoundingClientRect().x,
    exportButtonX:document.querySelector('.invoice-export-button')!.getBoundingClientRect().x,
    camera:document.querySelector('.canvas-camera-content')!.getAttribute('style'),
  }))
  const client=await context.newCDPSession(page)
  for(const fullscreen of [false,true]){
    if(fullscreen){await page.getByRole('button',{name:'Fullscreen',exact:true}).tap();await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true)}
    const initial=await measure(),box=(await target.boundingBox())!,x=box.x+box.width/2,y=box.y+box.height/2
    await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y,id:1}]})
    await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+20,y:y-10,id:1}]})
    await expect(page.locator('.invoice-save-status')).toHaveText('Editing…')
    expect(await measure()).toEqual(initial)
    await client.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]})
    await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
    expect(await measure()).toEqual(initial)
  }
  // Clear selection using its keyboard alternative, then tap the same visible object.
  await target.focus();await page.keyboard.press('Escape')
  const beforeSelection=await measure()
  await target.tap()
  await expect(target).toHaveAttribute('aria-pressed','true')
  expect(await measure()).toEqual(beforeSelection)
})
