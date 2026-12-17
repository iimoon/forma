import { PAGE, type Box, type Diagnostic, type ResolvedPage } from './model'
import { rotatedBounds } from './transforms'
export function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}
export function analyzeCollisions(pages: ResolvedPage[]): Diagnostic[] {
  const result: Diagnostic[] = []
  for (const page of pages) {
    const decorations = page.primitives.filter(p => p.decoration).map(p=>{
      const box=p.kind==='shape'&&p.stroke ? {...p,x:p.x-p.stroke.widthMm/2,y:p.y-p.stroke.widthMm/2,width:p.width+p.stroke.widthMm,height:p.height+p.stroke.widthMm}:p
      return p.rotation?{...box,...rotatedBounds(box,p.rotation)}:box
    })
    const printable = page.printableBox ?? { x: PAGE.margin, y: PAGE.margin, width: page.width - PAGE.margin * 2, height: page.height - PAGE.margin * 2 }
    for (const shape of decorations) {
      if (shape.x < printable.x || shape.y < printable.y || shape.x + shape.width > printable.x + printable.width || shape.y + shape.height > printable.y + printable.height) result.push({ code: 'SAFE_MARGIN', severity: 'warning', sourceId: shape.sourceId, pageIndex: page.index, region: shape, message: `${shape.sourceId}: outside the recommended printable margin. Move inside the margin.` })
      const overlaps = page.primitives.filter(p => p.kind === 'text' && !p.decoration && p.text.trim() && intersects(shape, p))
      // Geometry cannot establish contrast. Protected text stays critical even
      // when a decoration is behind it; do not assume backgrounds are harmless.
      for (const text of overlaps) {
        if (text.kind !== 'text') continue
        result.push({ code: text.protected ? 'PROTECTED_OVERLAP' : 'TEXT_OVERLAP', severity: text.protected ? 'critical' : 'warning', sourceId: shape.sourceId, pageIndex: page.index, region: text, message: `${shape.sourceId} overlaps ${text.sourceId}. ${shape.layer === 'background' ? 'Check background contrast.' : 'Move the decoration or review legibility.'}` })
      }
    }
    for (let i = 0; i < decorations.length; i++) for (let j = i + 1; j < decorations.length; j++) {
      const a = decorations[i]!, b = decorations[j]!
      if (a.sourceId !== b.sourceId && intersects(a, b)) result.push({ code: 'DECORATION_OVERLAP', severity: 'info', sourceId: a.sourceId, pageIndex: page.index, region: a, message: `${a.sourceId} overlaps ${b.sourceId}; review the intended layering.` })
    }
  }
  return result
}
