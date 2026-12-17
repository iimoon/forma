import {expect,test} from '@playwright/test'
import {AxeBuilder} from '@axe-core/playwright'
for(const width of [390,1440])for(const theme of ['light','dark']as const)test(`public landing ${width}px ${theme}: accessible static proof and honest capabilities`,async({page,browserName})=>{
 await page.setViewportSize({width,height:1000});await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'})
 await page.goto('/');await expect(page.getByRole('heading',{level:1,name:'Invoicing, without the constraints.'})).toBeVisible()
 await expect(page.getByRole('button',{name:/Switch to .* theme/})).toHaveCount(1)
 await expect(page.getByRole('button',{name:'Finished view. Reduced motion enabled.',exact:true})).toBeDisabled()
 await page.getByRole('link',{name:'See it in action',exact:true}).click();await expect(page.locator('#demo')).toHaveAttribute('data-playing','false')
 await expect(page.getByText('An uncached first visit needs a connection.',{exact:false})).toBeVisible()
 await expect(page.getByText('Clearing browser storage can remove saved work.',{exact:false})).toBeVisible()
 await page.locator('.landing-paper').first().scrollIntoViewIfNeeded()
 await expect(page.locator('.landing-paper-svg').first()).toContainText('North Studio')
 await expect(page.locator('.landing-paper .canvas-interaction')).toHaveCount(0)
 await expect(page.locator('.demo-document')).toHaveCSS('color-scheme','light')
 if(width===390)expect((await page.locator('.public-workflow li').first().locator(':scope>div:not(.workflow-mobile-paper)').boundingBox())!.width).toBeGreaterThan(240)
 expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false)
 if(browserName!=='firefox')expect((await new AxeBuilder({page}).analyze()).violations).toEqual([])
 await page.getByRole('button',{name:/Switch to .* theme/}).click();await expect(page.locator('html')).toHaveAttribute('data-theme',theme==='dark'?'light':'dark')
})

test('initial stopped demo does not inspect animations and offscreen papers defer their fonts',async({page})=>{
 await page.setViewportSize({width:390,height:700})
 await page.addInitScript(()=>{const evidence={inspections:0};Object.assign(window,{demoEvidence:evidence});const original=Element.prototype.getAnimations;Element.prototype.getAnimations=function(options){if(this.matches('.demo-document'))evidence.inspections++;return original.call(this,options)}})
 await page.goto('/');await expect(page.locator('#public-title')).toBeVisible()
 const paper=page.locator('.landing-paper').first(),art=paper.locator('.landing-paper-svg')
 await expect(art.locator('svg')).toHaveCount(0)
 const before=await paper.boundingBox();expect(before!.height).toBeGreaterThan(0)
 expect(await page.evaluate(()=>(window as Window&{demoEvidence?:{inspections:number}}).demoEvidence?.inspections)).toBe(0)
 expect(await page.evaluate(()=>performance.getEntriesByType('resource').some(entry=>/lora-latin-700-normal/.test(entry.name)))).toBe(false)
 await page.evaluate(async()=>{await navigator.serviceWorker.ready;if(!navigator.serviceWorker.controller)await new Promise<void>(resolve=>navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(),{once:true}))})
 await page.context().setOffline(true)
 await paper.scrollIntoViewIfNeeded();await expect(art).toContainText('North Studio');await expect(art.locator('svg')).toBeVisible();await page.evaluate(()=>document.fonts.ready)
 expect(await page.evaluate(()=>document.fonts.check('12px "noto-sans-latin-semibold"'))).toBe(true)
 const after=await paper.boundingBox();expect(after!.width).toBeCloseTo(before!.width,2);expect(after!.height).toBeCloseTo(before!.height,2)
})
test('landing narrow closing reserves paper space and tablet step numbers stay intact',async({page})=>{
 await page.setViewportSize({width:320,height:900});await page.goto('/');await expect(page.locator('.public-close h2')).toBeVisible()
 const action=(await page.locator('.public-close .ui-button').boundingBox())!,paper=(await page.locator('.closing-paper').boundingBox())!
 expect(paper.y).toBeGreaterThan(action.y+action.height)
 await page.setViewportSize({width:768,height:1000})
 for(const number of await page.locator('.workflow-number').all())expect(await number.evaluate(node=>{const range=document.createRange();range.selectNodeContents(node);return new Set(Array.from(range.getClientRects(),rect=>Math.round(rect.y*10)/10)).size})).toBe(1)
})
test('landing replay changes presentation only, can pause/replay and stops offscreen or for reduced motion',async({page})=>{
 await page.addInitScript(()=>{
  const evidence={opens:0,writes:0};Object.assign(window,{landingEvidence:evidence})
  const open=indexedDB.open.bind(indexedDB);indexedDB.open=(...args:Parameters<IDBFactory['open']>)=>{evidence.opens++;return open(...args)}
  const write=Storage.prototype.setItem;Storage.prototype.setItem=function(...args:Parameters<Storage['setItem']>){evidence.writes++;return write.apply(this,args)}
 })
 await page.emulateMedia({reducedMotion:'no-preference'});await page.clock.install();await page.goto('/')
 await page.getByRole('link',{name:'See it in action',exact:true}).click();const demo=page.locator('#demo')
 await expect(demo).toHaveAttribute('data-playing','true');await expect(demo).toHaveAttribute('data-step','0')
 await page.clock.runFor(2200);await expect(demo).toHaveAttribute('data-step','1')
 await page.getByRole('button',{name:'Pause demonstration',exact:true}).click();await page.clock.runFor(4000);await expect(demo).toHaveAttribute('data-step','1')
 await page.getByRole('button',{name:'Replay demonstration from the beginning',exact:true}).click();await expect(demo).toHaveAttribute('data-step','0')
 // Flush each React commit before advancing its next effect-owned timer.
 // A single long virtual-clock jump does not flush those commits in WebKit.
 for(const [duration,next] of [[2200,1],[2800,2],[2900,3],[3000,4],[2000,5],[550,0]]){await page.clock.runFor(duration!);await expect(demo).toHaveAttribute('data-step',String(next))}
 await page.getByRole('button',{name:'Pause demonstration',exact:true}).click();await expect(demo).toHaveAttribute('data-playing','false')
 await page.getByRole('button',{name:'Play demonstration',exact:true}).click();await page.locator('#privacy').scrollIntoViewIfNeeded();await expect(demo).toHaveAttribute('data-playing','false')
 await page.getByRole('link',{name:'See it in action',exact:true}).click();await expect(demo).toHaveAttribute('data-playing','true')
 await page.emulateMedia({reducedMotion:'reduce'});await expect(demo).toHaveAttribute('data-playing','false');await expect(demo).toHaveAttribute('data-step','4')
 await page.locator('[data-stage="2"]').evaluate(node=>node.scrollIntoView({block:'center'}));await expect(page.locator('.workflow-visual')).toHaveAttribute('data-active','2')
 expect(await page.evaluate(()=>(window as Window&{landingEvidence?:{opens:number;writes:number}}).landingEvidence)).toEqual({opens:0,writes:0})
})
