import {test,expect} from '@playwright/test'

for(const theme of ['light','dark'] as const)test(`development startup is styled before the app module opens in ${theme}`,async({page})=>{
  await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'})
  let release!:()=>void
  const gate=new Promise<void>(resolve=>{release=resolve})
  await page.route('**/src/main.tsx',async route=>{await gate;await route.continue().catch(()=>{})})
  try {
    await page.goto('/app',{waitUntil:'commit'})
    const boot=page.locator('.boot-startup')
    await expect(boot.locator('[data-visible=true]')).toBeVisible()
    await expect(boot.locator('.loading-paper-mark')).toHaveCSS('width','64px')
    await expect(boot).toHaveCSS('background-color',theme==='dark'?'rgb(34, 37, 38)':'rgb(246, 245, 242)')
    expect(await boot.evaluate(node=>getComputedStyle(node).fontFamily)).toContain('Forma UI')
    expect((await boot.getByRole('heading').boundingBox())?.height).toBe(1)
    release()
    await expect(page.getByRole('heading',{name:'Recent invoices',exact:true})).toBeVisible()
    await expect(boot).toHaveCount(0)
  }finally{release()}
})

test('cold and cached development navigation preserve React initialization order',async({page})=>{
  const errors:string[]=[]
  page.on('pageerror',error=>errors.push(error.message))
  await page.goto('/app')
  await expect(page.getByRole('heading',{name:'Recent invoices',exact:true})).toBeVisible()
  for(let attempt=0;attempt<3;attempt++){
    await page.reload()
    await expect(page.getByRole('heading',{name:'Recent invoices',exact:true})).toBeVisible()
  }
  expect(errors).toEqual([])
})
