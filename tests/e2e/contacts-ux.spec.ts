import {expect,test} from '@playwright/test'
import {AxeBuilder} from '@axe-core/playwright'

for(const width of [320,390,1440])for(const theme of ['light','dark']as const)test(`contacts layout ${width}px ${theme}`,async({page,browserName})=>{
  await page.setViewportSize({width,height:844});await page.emulateMedia({colorScheme:theme})
  await page.goto('/app/contacts')
  await expect(page.getByText('No saved contacts yet.',{exact:false})).toBeVisible()
  const form=page.locator('.contacts-form'),name=page.getByLabel('Contact name',{exact:true}),save=page.getByRole('button',{name:'Save contact',exact:true})
  const box=await form.boundingBox();expect(box!.width).toBeLessThanOrEqual(681)
  for(const control of [name,save,page.getByRole('button',{name:'New contact',exact:true})])expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(43.9)
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false)
  if(width===1440){const list=await page.locator('.contacts-saved').boundingBox();expect(list!.x).toBeGreaterThan(box!.x+box!.width)}
  // Firefox crashes inside Axe runPartialRecursive in this installed engine.
  // Keep its functional coverage; Chromium/WebKit perform both full-page audits.
  if(browserName!=='firefox')expect((await new AxeBuilder({page}).analyze()).violations).toEqual([])
  await name.fill('North Studio');await page.getByLabel('Email',{exact:true}).fill('studio@example.test');await save.click()
  await expect(page.getByRole('button',{name:'Edit North Studio',exact:true})).toBeVisible()
  await expect(name).toHaveValue('')
  await page.getByRole('button',{name:'Edit North Studio',exact:true}).click();await expect(name).toHaveValue('North Studio')
  await expect(page.getByLabel('Email',{exact:true})).toHaveValue('studio@example.test')
  await page.getByRole('combobox',{name:'Contact type',exact:true}).isDisabled().then(value=>expect(value).toBe(true))
  await page.reload();await expect(page.getByRole('button',{name:'Edit North Studio',exact:true})).toBeVisible()
  if(browserName!=='firefox')expect((await new AxeBuilder({page}).analyze()).violations).toEqual([])
})
