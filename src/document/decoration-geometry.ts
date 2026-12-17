import type { DecorationDefinition } from '../domain/template/model'
import type { Box, ResolvedPage } from './model'

export type DecorationPlacement = { pageIndex:number; origin:Box; box:Box }
const extent = (dimension:DecorationDefinition['width'], reference:number) => dimension.mode === 'fixed' ? dimension.mm : reference * dimension.ratio - 2 * dimension.insetMm
// One post-flow placement function for painting and editor interaction. No text
// measurement or pagination here; only geometry already resolved by the engine.
export function decorationPlacements(decoration:DecorationDefinition, pages:readonly ResolvedPage[]):DecorationPlacement[] {
  const placements:DecorationPlacement[] = []
  for (const page of pages) {
    const anchor = decoration.anchor
    const origin = anchor.kind === 'page' ? anchor.scope === 'all' || (anchor.scope==='specific'?page.index===anchor.index:page.index === 0)
      ? anchor.referenceBox === 'page' ? { x:0,y:0,width:page.width,height:page.height } : page.printableBox ?? { x:18,y:18,width:page.width-36,height:page.height-36 } : undefined
      : page.sections.find(section => section.sectionId === anchor.sectionId)
    if (!origin) continue
    placements.push({ pageIndex:page.index, origin, box:{x:origin.x+decoration.xMm,y:origin.y+decoration.yMm,width:extent(decoration.width,origin.width),height:extent(decoration.height,origin.height)} })
    if (anchor.kind === 'section') break
  }
  return placements
}
