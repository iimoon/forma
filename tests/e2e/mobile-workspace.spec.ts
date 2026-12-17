import {test,expect,type Locator,type Page} from '@playwright/test'
import {AxeBuilder} from '@axe-core/playwright'
import {setCanvasViewMenu} from '../helpers/canvas-view'

test.use({hasTouch:true,serviceWorkers:'block'})
async function rect(locator:Locator){const box=await locator.boundingBox();if(!box)throw Error('Missing visible control');return box}
async function createInvoice(page:Page){
  await page.goto('/app/invoices/new')
  await page.getByRole('button',{name:'Create local draft',exact:true}).click()
  await page.getByLabel('Seller name').fill('Synthetic mobile workspace')
  await page.getByLabel('Client name').fill('Synthetic client')
  await page.getByLabel('Due date').fill('2026-12-20')
  await page.getByRole('button',{name:'Add line item',exact:true}).click()
  await page.getByLabel('Description 1').fill('Workspace check')
  await page.getByLabel('Unit price 1').fill('100')
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
}

for(const width of [320,390])for(const theme of ['light','dark']as const)test(`phone workspace ${width}px ${theme}: aligned controls, panel icons and fullscreen`,async({page})=>{
  await page.setViewportSize({width,height:844})
  await page.emulateMedia({colorScheme:theme})
  await page.addInitScript(()=>{
    Object.assign(window,{themeClickLabels:[]})
    document.addEventListener('click',event=>{const control=event.target instanceof Element?event.target.closest('button.theme-toggle'):null;if(control)(window as Window&{themeClickLabels?:string[]}).themeClickLabels?.push(control.getAttribute('aria-label')??'')},true)
  })
  await createInvoice(page)
  await expect(page.locator('html')).toHaveAttribute('data-theme',theme)
  const header=page.locator('.shell-header'),menu=header.getByRole('button',{name:'Open navigation'}),toggle=header.getByRole('button',{name:/Switch to .* theme/})
  const m=await rect(menu),t=await rect(toggle)
  expect(m.width).toBeCloseTo(44,3);expect(m.height).toBeCloseTo(44,3);expect(t.width).toBeCloseTo(44,3);expect(t.height).toBeCloseTo(44,3)
  expect(Math.abs(m.y-t.y)).toBeLessThan(1);expect(m.x).toBeCloseTo(12,3)
  expect((await rect(header)).height).toBeLessThanOrEqual(64)
  await menu.click();await expect(page.getByRole('dialog')).toBeVisible();await page.keyboard.press('Escape');await expect(menu).toBeFocused()
  expect((await rect(page.locator('.invoice-toolbar'))).height).toBeLessThanOrEqual(112)
  await expect(page.getByRole('button',{name:'Issue invoice',exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Save now',exact:true})).toBeVisible()
  const views=page.getByRole('group',{name:'Editor view'})
  await views.getByRole('button',{name:'Design',exact:true}).click()
  await expect(page.locator('.canvas-camera-toolbar')).toBeVisible()
  expect((await rect(page.locator('.canvas-camera-toolbar'))).height).toBeLessThanOrEqual(44.1)
  await expect(page.getByRole('button',{name:'Fit page',exact:true})).toBeVisible()
  const panels=page.getByRole('navigation',{name:'Design panels'})
  await expect(panels).toBeVisible()
  const boxes=[]
  for(const name of ['Add','Layers','Design','Properties']){
    const button=panels.getByRole('button',{name,exact:true}),box=await rect(button),icon=await rect(button.locator('svg'))
    boxes.push(box)
    expect(box.width).toBeGreaterThanOrEqual(43.9);expect(box.height).toBeGreaterThanOrEqual(55.9)
    expect(Math.abs(icon.x+icon.width/2-box.x-box.width/2)).toBeLessThan(1)
    expect(box.x).toBeGreaterThanOrEqual(-.1);expect(box.x+box.width).toBeLessThanOrEqual(width+.1)
  }
  expect(new Set(boxes.map(box=>Math.round(box.y*100)/100)).size).toBe(1)
  for(const name of ['Add','Layers','Design','Properties']){
    await panels.getByRole('button',{name,exact:true}).click()
    await expect(page.locator('.mobile-panel-slot[data-open=true]')).toBeVisible()
  }
  await panels.getByRole('button',{name:'Properties',exact:true}).click()
  await setCanvasViewMenu(page)
  await page.locator('.canvas-fullscreen-control').filter({hasText:'Fullscreen'}).click()
  await expect.poll(()=>page.evaluate(()=>!!document.fullscreenElement)).toBe(true)
  const fullscreenWidth=await page.evaluate(()=>innerWidth)
  test.info().annotations.push({type:'fullscreen viewport',description:`Requested ${width}px; native fullscreen ${fullscreenWidth}px. Desktop Firefox may expand to its host window.`})
  const viewMenu=await setCanvasViewMenu(page)
  await expect(viewMenu.locator('.canvas-fullscreen-control')).toHaveText('Exit fullscreen')
  const themeControl=viewMenu.getByRole('button',{name:/Switch to .* theme/})
  await expect(themeControl).toBeVisible()
  const action=await themeControl.getAttribute('aria-label')
  expect(action).toMatch(/^Switch to (light|dark) theme$/)
  await themeControl.click()
  await test.info().attach('fullscreen-theme-state',{contentType:'application/json',body:JSON.stringify({action,fullscreenWidth,...await page.evaluate(()=>({theme:document.documentElement.dataset.theme,systemDark:matchMedia('(prefers-color-scheme: dark)').matches,clicks:(window as Window&{themeClickLabels?:string[]}).themeClickLabels}))})})
  await expect(page.locator('html')).toHaveAttribute('data-theme',action==='Switch to light theme'?'light':'dark')
  await setCanvasViewMenu(page,false)
  await views.getByRole('button',{name:'Content',exact:true}).click()
  for(const control of [page.getByRole('button',{name:'Exit fullscreen',exact:true}),page.getByRole('button',{name:'Export PDF',exact:true}),page.locator('.workspace-theme-control>.theme-toggle')]){
    const box=await rect(control);expect(box.x).toBeGreaterThanOrEqual(-.1);expect(box.x+box.width).toBeLessThanOrEqual(fullscreenWidth+.1);expect(box.height).toBeGreaterThanOrEqual((fullscreenWidth<768?44:40)-.1)
  }
  await expect(page.getByLabel('Seller name')).toHaveValue('Synthetic mobile workspace')
  await page.getByRole('button',{name:'Exit fullscreen',exact:true}).click()
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  await expect.poll(()=>page.evaluate(()=>innerWidth)).toBe(width)
  await views.getByRole('button',{name:'Design',exact:true}).click()
  const axe=await new AxeBuilder({page}).include('.shell-header').include('.invoice-toolbar').include('.invoice-view-switch').include('.mobile-design-tools').analyze()
  expect(axe.violations).toEqual([])
  await views.getByRole('button',{name:'Content',exact:true}).click()
  await page.setViewportSize({width:1440,height:1000})
  await expect(page.locator('.invoice-export-label')).toBeVisible()
  await expect(page.locator('.invoice-save-label')).toBeVisible()
  await expect(page.getByLabel('Seller name')).toHaveValue('Synthetic mobile workspace')
})
