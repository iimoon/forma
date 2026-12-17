import {expect,test,type Page} from '@playwright/test'
import {AxeBuilder} from '@axe-core/playwright'
import {realDraft} from '../fixtures/real-invoices'
import {storedInvoice} from '../../src/services/persistence/stored-invoice'

test.use({hasTouch:true,serviceWorkers:'block'})
async function seed(page:Page,count=8){
  await page.goto('/app/invoices/new');await page.getByRole('button',{name:'Create local draft',exact:true}).click()
  await expect(page.locator('.invoice-save-status')).toHaveText('Saved locally')
  const records=Array.from({length:count},(_,index)=>storedInvoice(realDraft(1,{id:crypto.randomUUID(),invoiceNumber:`UX-${String(index+1).padStart(4,'0')}`,client:{name:index===0?'Aster Studio':'Willow Publishing',address:'',email:''},issueDate:`2026-12-${String(index%20+1).padStart(2,'0')}`,dueDate:'2026-12-28',updatedAt:`2026-12-08T09:00:${String(index%60).padStart(2,'0')}.000Z`,items:[{id:crypto.randomUUID(),description:'Synthetic invoice',quantityInput:'1',unitPriceInput:index===0?'14028796.32':'1200'}]})))
  await page.evaluate(records=>new Promise<void>((resolve,reject)=>{const request=indexedDB.open('forma-invoices');request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result,tx=db.transaction('invoices','readwrite'),store=tx.objectStore('invoices');store.clear();for(const row of records)store.put(row);tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>{db.close();reject(tx.error)}}}),records)
  await page.goto('/app/invoices');await expect(page.locator('.invoice-result-summary>[role=status]')).toHaveText(`${count} invoices`)
}

for(const width of [320,390])for(const theme of ['light','dark']as const)test(`invoice library mobile ${width}px ${theme}: clear rows, optional filters and safe actions`,async({page})=>{
  await page.setViewportSize({width,height:844});await page.emulateMedia({colorScheme:theme})
  await seed(page)
  await expect(page.getByRole('region',{name:'Invoice filters'})).toBeHidden()
  await expect(page.getByRole('combobox',{name:'Sort invoices'})).toBeVisible()
  await expect(page.getByRole('navigation',{name:'Invoice pages'})).toHaveCount(0)
  await expect(page.getByRole('button',{name:'Duplicate UX-0001',exact:true})).toBeHidden()
  const filter=page.getByRole('button',{name:'Filters',exact:true}),search=page.getByRole('searchbox',{name:'Search invoices'})
  for(const control of [filter,search,page.getByRole('button',{name:'Actions for UX-0001',exact:true})]){
    const box=await control.boundingBox();expect(box).not.toBeNull();expect(box!.height).toBeGreaterThanOrEqual(43.9);expect(box!.x+box!.width).toBeLessThanOrEqual(width+.1)
  }
  await filter.click();await page.getByRole('combobox',{name:'Currency',exact:true}).selectOption('EUR')
  await expect(page.getByText('No invoices match these filters.')).toBeVisible()
  await page.getByRole('button',{name:/^Filters/}).click();await expect(page.getByRole('region',{name:'Invoice filters'})).toBeHidden()
  await expect(page.getByRole('button',{name:'Filters (1 active)',exact:true})).toBeVisible()
  await page.getByRole('button',{name:'Clear filters',exact:true}).click()
  await expect(page.locator('.invoice-result-summary>[role=status]')).toBeFocused()
  await search.fill('Aster');await expect(page.locator('.invoice-library-records>li')).toHaveCount(1)
  const row=page.locator('.invoice-record').first(),amount=row.locator('.invoice-record-amount')
  await expect(amount).toContainText('14,028,796.32')
  expect(await amount.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1)
  const actions=row.getByRole('button',{name:'Actions for UX-0001',exact:true})
  await actions.focus();await actions.press('Enter');await expect(row.getByRole('button',{name:'Duplicate UX-0001',exact:true})).toBeVisible()
  expect((await new AxeBuilder({page}).analyze()).violations).toEqual([])
  await actions.press('Escape');await expect(actions).toHaveAttribute('aria-expanded','false');await expect(actions).toBeFocused()
  await actions.click();await row.getByRole('button',{name:'Delete UX-0001',exact:true}).click()
  await expect(page.getByRole('alertdialog')).toContainText('UX-0001')
  await page.getByRole('button',{name:'Keep draft',exact:true}).click();await expect(actions).toBeFocused()
  await actions.click();await row.getByRole('button',{name:'Duplicate UX-0001',exact:true}).click()
  await expect(page.getByLabel('Client name (required)',{exact:true})).toHaveValue('Aster Studio')
  await page.goto('/app/invoices');await search.fill('Aster');await expect(page.locator('.invoice-library-records>li')).toHaveCount(2)
  await page.getByRole('button',{name:'Clear filters',exact:true}).click()
  await expect(page.locator('.invoice-result-summary>[role=status]')).toHaveText('9 invoices')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false)
  const axe=await new AxeBuilder({page}).analyze();expect(axe.violations).toEqual([])
})

test('invoice library pagination disappears after last-page deletion and focus stays reachable',async({page})=>{
  await page.setViewportSize({width:390,height:844});await seed(page,21)
  await page.getByRole('combobox',{name:'Sort invoices'}).selectOption('number')
  await page.getByRole('button',{name:'Next page',exact:true}).click();await expect(page.getByText('Page 2 of 2',{exact:true})).toBeVisible()
  await expect(page.locator('.invoice-library-records>li')).toHaveCount(1)
  await expect(page.locator('.invoice-result-summary>[role=status]')).toBeFocused()
  await page.getByRole('button',{name:'Actions for UX-0021',exact:true}).click()
  await page.getByRole('button',{name:'Delete UX-0021',exact:true}).click()
  await page.getByRole('button',{name:'Delete draft permanently',exact:true}).click()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page.locator('.invoice-result-summary>[role=status]')).toHaveText('20 invoices')
  await expect(page.getByRole('navigation',{name:'Invoice pages'})).toHaveCount(0)
  await expect(page.locator('.invoice-library-records>li')).toHaveCount(20)
  await expect(page.locator('.invoice-result-summary>[role=status]')).toBeFocused()
})

test('invoice library desktop filters stay visible and focused filters survive narrowing',async({page})=>{
  await seed(page)
  const status=page.getByRole('combobox',{name:'Status',exact:true})
  await expect(status).toBeVisible();await status.focus()
  await page.setViewportSize({width:320,height:844})
  await expect(status).toBeVisible();await expect(status).toBeFocused()
  await page.getByRole('button',{name:/^Filters/}).click();await expect(status).toBeHidden()
  await page.setViewportSize({width:195,height:450})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth)).toBe(false)
})

test('invoice library stale deletion retains data and returns to a reachable recovery control',async({page})=>{
  await page.setViewportSize({width:390,height:844});await seed(page)
  await page.getByRole('button',{name:'Actions for UX-0001',exact:true}).click()
  await page.getByRole('button',{name:'Delete UX-0001',exact:true}).click()
  await page.evaluate(()=>new Promise<void>((resolve,reject)=>{
    const request=indexedDB.open('forma-invoices');request.onsuccess=()=>{
      const db=request.result,tx=db.transaction('invoices','readwrite'),store=tx.objectStore('invoices')
      const read=store.getAll();read.onsuccess=()=>{const record=read.result.find((row:{invoiceNumber:string})=>row.invoiceNumber==='UX-0001');record.revision++;store.put(record)}
      tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>{db.close();reject(tx.error)}
    }
  }))
  await page.getByRole('button',{name:'Delete draft permanently',exact:true}).click()
  await expect(page.getByRole('alertdialog').getByRole('alert')).toContainText('changed')
  await page.getByRole('button',{name:'Keep draft',exact:true}).click()
  await expect(page.getByRole('searchbox',{name:'Search invoices'})).toBeFocused()
  await page.getByRole('button',{name:'Retry invoices',exact:true}).click()
  await expect(page.locator('.invoice-result-summary>[role=status]')).toHaveText('8 invoices')
  await expect(page.getByRole('link',{name:/^UX-0001 Draft Aster Studio/})).toBeVisible()
})
