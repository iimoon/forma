import {expect,type Page} from '@playwright/test'

// View controls use the same native disclosure at every responsive width.
export async function setCanvasViewMenu(page:Page,open=true){
 const menu=page.locator('.canvas-view-menu:visible').first()
 const summary=menu.locator(':scope > summary')
 await expect(summary).toBeVisible()
 if((await menu.getAttribute('open')!==null)!==open)await summary.click()
 await expect(menu).toHaveJSProperty('open',open)
 return menu
}
