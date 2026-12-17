import {test,expect,type Page} from '@playwright/test'
import {readFile} from 'node:fs/promises'

test.use({serviceWorkers:'block'})
const releases=new Set<()=>void>()
test.afterEach(()=>{for(const release of releases)release();releases.clear()})
async function hold(page:Page,key:string) {
 const manifest=JSON.parse(await readFile('dist/.vite/manifest.json','utf8')) as Record<string,{file:string}>
 let release!:()=>void,requested!:()=>void
 const wait=new Promise<void>(resolve=>{release=resolve}),request=new Promise<void>(resolve=>{requested=resolve})
 releases.add(release)
 await page.route('**/'+manifest[key]!.file,async route=>{requested();await wait;if(!page.isClosed())await route.continue().catch(()=>{})})
 return {release,request}
}

test('startup waits for the parsed HTML root before initial navigation',async({page})=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message))
 let release!:()=>void,requested!:()=>void
 const wait=new Promise<void>(resolve=>{release=resolve}),request=new Promise<void>(resolve=>{requested=resolve})
 releases.add(release)
 await page.route('**/loading-parser-probe.js',async route=>{requested();await wait;await route.fulfill({body:''})})
 await page.route('**/app',async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text()).replace('</head>','<script src="/loading-parser-probe.js"></script></head>')})})
 const manifest=JSON.parse(await readFile('dist/.vite/manifest.json','utf8')) as Record<string,{file:string}>
 const initialRoute=page.waitForResponse(response=>response.url().endsWith(manifest['index.html']!.file))
 await page.goto('/app',{waitUntil:'commit'});await request;await (await initialRoute).finished()
 expect(await page.evaluate(()=>({state:document.readyState,root:!!document.getElementById('root')}))).toEqual({state:'loading',root:false})
 release()
 await expect(page.getByRole('heading',{name:'Recent invoices',exact:true})).toBeVisible()
 expect(errors).toEqual([])
})

test('startup has a bounded paper animation, recovery and a static reduced-motion path',async({page,browserName})=>{
 await page.addInitScript(()=>{
   const samples:{elapsed:number;visibility:string}[]=[];Object.assign(window,{startupSamples:samples})
   const observer=new MutationObserver(()=>{
     const section=document.querySelector('.boot-startup>.loading-state')
     if(section?.getAttribute('data-visible')==='true'){samples.push({elapsed:performance.now(),visibility:'visible'});observer.disconnect()}
   })
   observer.observe(document,{subtree:true,attributes:true,attributeFilter:['data-visible']})
   try{localStorage.setItem('forma:theme:v1','light')}catch{/* Optional preference storage. */}
 })
 const entry=await hold(page,'index.html')
 await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'})
 await page.goto('/app',{waitUntil:'commit'})
 await expect(page.locator('.boot-startup .loading-paper-mark')).toBeVisible()
 await expect(page.locator('html')).toHaveAttribute('data-theme','light')
 expect(await page.evaluate(()=>{const samples=(window as Window&{startupSamples?:{elapsed:number;visibility:string}[]}).startupSamples??[];return samples.length>0&&samples.every(sample=>sample.elapsed>=170||sample.visibility==='hidden')})).toBe(true)
 expect(await page.locator('.boot-startup .loading-paper-mark').evaluate(node=>getComputedStyle(node,'::after').animationName)).toBe('none')
 await expect(page.locator('.boot-startup .startup-recovery')).toBeVisible({timeout:10000})
 entry.release()
 await expect(page.locator('.shell-header')).toBeVisible()
 await expect(page.locator('.startup-screen')).toHaveCount(0)
 const animatedEntry=await hold(page,'index.html')
 await page.emulateMedia({reducedMotion:'no-preference'})
 await page.reload({waitUntil:'commit'})
 await expect(page.locator('.boot-startup .loading-paper-mark')).toBeVisible()
 // WebKit holds CSS animation clocks until the held async entry finishes loading.
 if(browserName!=='webkit')await page.waitForFunction(()=>document.getAnimations().some(animation=>(animation as CSSAnimation).animationName==='paper-write'&&Number(animation.currentTime)>300))
 await expect(page.locator('.loading-paper-mark')).toHaveCSS('width','64px')
 expect(await page.evaluate(()=>{const timing=document.getAnimations().find(animation=>(animation as CSSAnimation).animationName==='paper-write')?.effect?.getTiming();return {duration:timing?.duration,iterations:timing?.iterations}})).toEqual({duration:1100,iterations:3})
 animatedEntry.release()
 await expect(page.locator('.shell-header')).toBeVisible()

})

test('slow navigation retains shell and content, announces the wait, and cached navigation does not flash',async({page})=>{
 await page.goto('/app');await expect(page.getByRole('heading',{name:'Recent invoices',exact:true})).toBeVisible()
 await page.evaluate(()=>Object.assign(window,{loadingHeader:document.querySelector('.shell-header')}))
 const templates=await hold(page,'src/features/templates/TemplatesPage.tsx')
 await page.getByRole('navigation',{name:'Primary navigation'}).getByRole('link',{name:'Templates',exact:true}).click()
 await templates.request
 await expect(page.locator('.route-pending [data-visible=true]')).toBeVisible()
 await expect(page.getByRole('heading',{name:'Recent invoices',exact:true})).toBeVisible()
 await expect(page.locator('.route-pending [role=status]')).toContainText('taking longer',{timeout:10000})
 templates.release()
 await expect(page.getByRole('heading',{name:'Templates',exact:true})).toBeVisible()
 expect(await page.evaluate(()=>(window as Window&{loadingHeader?:Element}).loadingHeader===document.querySelector('.shell-header'))).toBe(true)
 await expect(page.locator('.route-pending')).toHaveCount(0)
 await page.evaluate(()=>{
   Object.assign(window,{flashedLoading:false})
   new MutationObserver(()=>{if(document.querySelector('.route-pending [data-visible=true]'))Object.assign(window,{flashedLoading:true})}).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['data-visible']})
 })
 for(const name of ['Workspace','Templates'])await page.getByRole('navigation',{name:'Primary navigation'}).getByRole('link',{name,exact:true}).click()
 await expect(page.getByRole('heading',{name:'Templates',exact:true})).toBeVisible()
 expect(await page.evaluate(()=>(window as Window&{flashedLoading?:boolean}).flashedLoading)).toBe(false)
})

test('draft and design skeletons reserve editor geometry without delaying ready content',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.emulateMedia({colorScheme:'dark'})
 const draft=await hold(page,'src/features/editor/InvoiceDraftEditor.tsx')
 await page.goto('/app/invoices/new');await page.getByRole('button',{name:'Create local draft',exact:true}).click()
 await draft.request
 await expect(page.locator('[data-loading=invoice][data-visible=true]')).toBeVisible()
 expect(await page.locator('[data-loading=invoice] .loading-visual').evaluate(node=>getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(1)
 draft.release();await page.getByLabel('Seller name').fill('Loading checkpoint seller')
 await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
 const design=await hold(page,'src/features/studio/InvoiceDesignPanel.tsx')
 await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:'Design',exact:true}).click()
 await expect(page.locator('[data-loading=design][data-visible=true]')).toBeVisible()
 await expect(page.getByLabel('Seller name')).toHaveValue('Loading checkpoint seller')
 design.release()
 await page.getByRole('navigation',{name:'Design panels'}).getByRole('button',{name:'Properties',exact:true}).click()
 await expect(page.getByRole('region',{name:'Design properties'})).toBeVisible()
 await expect(page.locator('[data-loading=design]')).toHaveCount(0)
})

test('optional resource failures retain the editor and its committed draft',async({page})=>{
 const manifest=JSON.parse(await readFile('dist/.vite/manifest.json','utf8')) as Record<string,{file:string}>
 await page.route('**/'+manifest['src/features/studio/ResourcePanel.tsx']!.file,route=>route.abort())
 await page.goto('/app/invoices/new');await page.getByRole('button',{name:'Create local draft',exact:true}).click()
 await page.getByLabel('Seller name').fill('Retained after failed tools')
 await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
 const url=page.url()
 await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:'Design',exact:true}).click()
 await page.getByRole('button',{name:'Images & signatures',exact:true}).click()
 await expect(page.getByRole('alert').filter({hasText:'Images & signatures couldn’t open.'})).toBeVisible()
 await expect(page.locator('.shell-header')).toBeVisible()
 await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:'Content',exact:true}).click()
 await expect(page.getByLabel('Seller name')).toHaveValue('Retained after failed tools')
 await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
 await expect(page).toHaveURL(url)
})

test('preview and resource loading use local placeholders and do not start editor work early',async({page})=>{
 const preview=await hold(page,'src/features/templates/TemplatePreviewContent.tsx')
 await page.goto('/app/templates')
 await expect(page.locator('[data-loading=preview][data-visible=true]').first()).toBeVisible()
 await expect(page.getByLabel('Search templates',{exact:true})).toBeEnabled()
 preview.release();await expect(page.locator('.template-print svg').first()).toBeVisible()
 await page.getByRole('navigation',{name:'Primary navigation'}).getByRole('link',{name:'New invoice',exact:true}).click()
 await page.getByRole('button',{name:'Create local draft',exact:true}).click()
 await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
 await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:'Design',exact:true}).click()
 const resources=await hold(page,'src/features/studio/ResourcePanel.tsx')
 await page.getByRole('button',{name:'Images & signatures',exact:true}).click()
 await expect(page.locator('[data-loading=resources][data-visible=true]').first()).toBeVisible()
 await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
 resources.release();await expect(page.getByLabel('Upload PNG or JPEG',{exact:true})).toBeVisible()
 await expect(page.locator('[data-loading=resources]:visible')).toHaveCount(0)
})

test('failed optional preview chunks keep the library and its search usable',async({page})=>{
 const manifest=JSON.parse(await readFile('dist/.vite/manifest.json','utf8')) as Record<string,{file:string}>
 await page.route('**/'+manifest['src/features/templates/TemplatePreviewContent.tsx']!.file,route=>route.abort())
 await page.goto('/app/templates')
 await expect(page.getByText('Open Studio to preview',{exact:true}).first()).toBeVisible()
 await page.getByLabel('Search templates',{exact:true}).fill('Classic')
 await expect(page.getByRole('heading',{name:'Templates',exact:true})).toBeVisible()
 await expect(page.getByLabel('Search templates',{exact:true})).toHaveValue('Classic')
 await expect(page.getByRole('heading',{name:'This page couldn’t open.',exact:true})).toHaveCount(0)
})

test('failed route chunks retain the shell and rapid superseded navigation cannot replace the final page',async({page})=>{
 const manifest=JSON.parse(await readFile('dist/.vite/manifest.json','utf8')) as Record<string,{file:string}>
 await page.goto('/app');await expect(page.locator('.shell-header')).toBeVisible()
 const invoices=await hold(page,'src/features/editor/InvoiceLibraryPage.tsx')
 await page.getByRole('navigation',{name:'Primary navigation'}).getByRole('link',{name:'Invoices',exact:true}).click()
 await invoices.request
 await page.getByRole('navigation',{name:'Primary navigation'}).getByRole('link',{name:'Workspace',exact:true}).click()
 invoices.release();await expect(page).toHaveURL('/app')
 await expect(page.getByRole('heading',{name:'Recent invoices',exact:true})).toBeVisible()
 await page.route('**/'+manifest['src/features/backup/BackupPage.tsx']!.file,route=>route.abort())
 await page.getByRole('navigation',{name:'Primary navigation'}).getByRole('link',{name:'Backup & storage',exact:true}).click()
 await expect(page.getByRole('heading',{name:'This page couldn’t open.',exact:true})).toBeVisible()
 await expect(page.locator('.shell-sidebar')).toBeVisible()
 await expect(page.locator('#route-content')).toHaveCount(1)
})

test('installed cached routes and first-use editor tools remain available offline',async({browser})=>{
 const context=await browser.newContext({serviceWorkers:'allow'}),page=await context.newPage()
 try{
   await page.goto('/app');await page.evaluate(()=>navigator.serviceWorker.ready)
   await page.reload();await page.waitForFunction(()=>!!navigator.serviceWorker.controller)
   await context.setOffline(true)
   await page.getByRole('navigation',{name:'Primary navigation'}).getByRole('link',{name:'Templates',exact:true}).click()
   await expect(page.getByRole('heading',{name:'Templates',exact:true})).toBeVisible()
   await page.getByRole('navigation',{name:'Primary navigation'}).getByRole('link',{name:'New invoice',exact:true}).click()
   await page.getByRole('button',{name:'Create local draft',exact:true}).click()
   await expect(page.getByLabel('Seller name')).toBeVisible()
   await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:'Design',exact:true}).click()
   await page.getByRole('button',{name:'Images & signatures',exact:true}).click()
   await expect(page.getByLabel('Upload PNG or JPEG',{exact:true})).toBeVisible()
   await expect(page.locator('.tool-load-error')).toHaveCount(0)
 }finally{await context.close()}
})

test('creation, invoice Design and resource tools retain independent loading boundaries',async({browser})=>{
 const manifest=JSON.parse(await readFile('dist/.vite/manifest.json','utf8')) as Record<string,{file:string}>
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage(),requested:string[]=[]
 page.on('request',request=>requested.push(request.url()))
 const loaded=(key:string)=>requested.some(url=>url.endsWith('/'+manifest[key]!.file))
 try{
  await page.goto('/app/invoices/new');await expect(page.getByRole('button',{name:'Create local draft',exact:true})).toBeVisible()
  expect(loaded('src/features/editor/InvoiceDraftEditor.tsx')).toBe(false)
  expect(requested.some(url=>url.includes('latin-400-normal')&&url.endsWith('.woff'))).toBe(false)
  await page.getByRole('button',{name:'Create local draft',exact:true}).click();await expect(page.getByLabel('Seller name')).toBeVisible()
  expect(loaded('src/features/editor/InvoiceDraftEditor.tsx')).toBe(true)
  expect(loaded('src/features/studio/InvoiceDesignPanel.tsx')).toBe(false)
  expect(loaded('src/features/studio/ResourcePanel.tsx')).toBe(false)
  await page.getByRole('group',{name:'Editor view'}).getByRole('button',{name:'Design',exact:true}).click();await expect(page.getByRole('region',{name:'Design properties'})).toBeVisible()
  expect(loaded('src/features/studio/InvoiceDesignPanel.tsx')).toBe(true)
  expect(loaded('src/features/studio/ResourcePanel.tsx')).toBe(false)
  await page.getByRole('button',{name:'Images & signatures',exact:true}).click();await expect(page.getByLabel('Upload PNG or JPEG',{exact:true})).toBeVisible()
  expect(loaded('src/features/studio/ResourcePanel.tsx')).toBe(true)
 }finally{await context.close()}
})
