import type { DecorationDefinition } from '../domain/template/model'
import { orderedDecorations } from '../domain/template/validation'
import type { Box, ResolvedDocument, Shape } from './model'
import type { TextMeasurer } from './text'
import type { DocumentInput } from './input'
import { decorationPlacements } from './decoration-geometry'
import { rotatedBounds } from './transforms'
import {imagePlacement,imageClip} from './image-geometry'

// Post-flow only: these objects cannot alter the page count or section positions.
export function appendDecorations(input: DocumentInput, document: ResolvedDocument, measurer: TextMeasurer): void {
  const legacy = !input.design
  const definitions: DecorationDefinition[] = input.design ? orderedDecorations(input.design) : input.decorations.map(decoration => ({
    id: decoration.id, name: decoration.label, kind: 'rectangle', visible: true, locked: false,
    xMm: decoration.x, yMm: decoration.y, width: { mode: 'fixed', mm: decoration.width }, height: { mode: 'fixed', mm: decoration.height },
    fill: '#a4aa9b', layer: decoration.layer, zIndex: 0, anchor: decoration.anchor,
  }))
  for (const decoration of definitions) {
    if (!decoration.visible) continue
    const placements = decorationPlacements(decoration, document.pages), anchor = decoration.anchor
    if (!placements.length && (anchor.kind === 'section'||anchor.scope==='specific')) document.diagnostics.push({ code:'MISSING_ANCHOR', severity:'warning', sourceId:decoration.id, message:anchor.kind==='page'
      ? `${decoration.name}: page ${anchor.index!+1} is absent. Decoration hidden; reassign or remove it.`
      : legacy ? `${decoration.name}: section “${anchor.sectionId}” is absent. Decoration hidden; reassign or remove it.`
      : `${decoration.name}: anchor fragment is absent. Decoration hidden; reassign or remove it.` })
    for (const { pageIndex, box } of placements) {
      const page = document.pages.find(value => value.index === pageIndex)!
      const primitiveStart=page.primitives.length
      const error = (code: string, message: string) => document.diagnostics.push({ code, severity: 'error', sourceId: decoration.id, pageIndex: page.index, region: box, message })
      if (!(box.width > 0 && box.height > 0) || !Object.values(box).every(Number.isFinite)) {
        error('INVALID_DECORATION_SIZE', 'Resolved decoration dimensions must be positive and finite. Nothing was clamped or applied to document flow.'); continue
      }
      let region: Box = box
      if(decoration.kind==='image'){
        const asset=input.resources?.find(asset=>asset.id===decoration.resourceId)
        if(!asset){error('MISSING_RESOURCE','Image bytes are missing or corrupt. Restore the local asset or remove the element before export.');continue}
        page.primitives.push({kind:'image',id:`${decoration.id}@${page.index}`,sourceId:decoration.id,resourceId:asset.id,dataUrl:asset.dataUrl,...box,paint:imagePlacement(box,asset.width,asset.height,decoration.fit,decoration.crop),clip:imageClip(box,asset.width,asset.height,decoration.fit,decoration.crop),opacity:decoration.opacity,decoration:true,layer:decoration.layer})
      }else if (decoration.kind === 'text') {
        const face=measurer.faces?.get(decoration.typography.fontId)??measurer
        if(face.fontId!==decoration.typography.fontId){error('FONT_MISMATCH','The text font is unavailable. Load its genuine local face before export.');continue}
        if (!decoration.text.trim()) continue
        for (const glyph of face.diagnostics(decoration.text)) error(glyph.reason, `${glyph.codePoint}: ${glyph.reason}. Use supported text.`)
        const size = decoration.typography.fontSizePt, height = face.lineHeight(size) * decoration.typography.lineHeight
        const lines = face.wrap(decoration.text, box.width, size)
        if (lines.length * height > box.height + 1e-8 || lines.some(line => line.width > box.width + 1e-8)) {
          error('DECORATION_TEXT_OVERFLOW', 'Decorative text does not fit its resolved box. Enlarge it or change the text/style explicitly.'); continue
        }
        for (const [index, line] of lines.entries()) {
          const offset = decoration.alignment === 'end' ? box.width - line.width : decoration.alignment === 'center' ? (box.width - line.width) / 2 : 0
          page.primitives.push({ kind: 'text', id: `${decoration.id}@${page.index}:${index}`, sourceId: decoration.id, text: line.text,
            x: box.x + offset, y: box.y + index * height, width: line.width, height,
            baseline: box.y + index * height + face.ascent(size), fontSize: size,...(face.fontId!==measurer.fontId?{fontId:face.fontId}:{}), color: decoration.typography.color,
            protected: false, decoration: true, layer: decoration.layer, ...(decoration.opacity === undefined ? {} : { opacity:decoration.opacity }) })
        }
      } else {
        const painted = { ...box }
        if (decoration.kind === 'divider') {
          if (decoration.thicknessMm > (decoration.orientation === 'horizontal' ? box.height : box.width)) {
            error('INVALID_DECORATION_SIZE', 'Divider thickness exceeds its resolved box.'); continue
          }
          if (decoration.orientation === 'horizontal') { painted.y += (box.height - decoration.thicknessMm) / 2; painted.height = decoration.thicknessMm }
          else { painted.x += (box.width - decoration.thicknessMm) / 2; painted.width = decoration.thicknessMm }
        }
        const style = decoration.kind === 'rectangle' || decoration.kind === 'ellipse' ? decoration : undefined
        if (style?.kind === 'rectangle' && (style.cornerRadiusMm ?? 0) > Math.min(box.width,box.height)/2) { error('INVALID_CORNER_RADIUS','Corner radius exceeds half the element size. Change it explicitly.'); continue }
        const shape: Shape = { kind:'shape', id:`${decoration.id}@${page.index}`, sourceId:decoration.id, ...painted,
          color:style ? style.fill === 'none' ? '#000000' : style.fill : decoration.kind === 'divider' ? decoration.color : '#000000', decoration:true, layer:decoration.layer,
          ...(decoration.opacity === undefined ? {} : {opacity:decoration.opacity}),
          ...(style?.fill === 'none' ? {fill:false} : {}), ...(style?.stroke ? {stroke:style.stroke} : {}),
          ...(style?.kind === 'ellipse' ? {geometry:'ellipse' as const} : {}),
          ...(style?.kind === 'rectangle' && style.cornerRadiusMm !== undefined ? {cornerRadiusMm:style.cornerRadiusMm} : {}) }
        if (decoration.kind === 'divider' && decoration.dashMm !== undefined) {
          const horizontal=decoration.orientation === 'horizontal', extent=horizontal ? painted.width : painted.height
          for(let offset=0,index=0; offset < extent; offset+=decoration.dashMm*2,index++) page.primitives.push({ ...shape, id:`${shape.id}:${index}`,
            ...(horizontal ? {x:painted.x+offset,width:Math.min(decoration.dashMm,extent-offset)} : {y:painted.y+offset,height:Math.min(decoration.dashMm,extent-offset)}) })
        } else page.primitives.push(shape)
        if (legacy) region = shape
        if (style?.stroke) region = {x:box.x-style.stroke.widthMm/2,y:box.y-style.stroke.widthMm/2,width:box.width+style.stroke.widthMm,height:box.height+style.stroke.widthMm}
      }

      if(decoration.rotation){
        const rotation={degrees:decoration.rotation,cx:box.x+box.width/2,cy:box.y+box.height/2}
        for(let index=primitiveStart;index<page.primitives.length;index++)page.primitives[index]!.rotation=rotation
        region=rotatedBounds(region,rotation)
      }
      const printable = page.printableBox ?? { x: 18, y: 18, width: page.width - 36, height: page.height - 36 }
      if (anchor.kind === 'section' && (region.y < printable.y || region.y + region.height > printable.y + printable.height)) {
        document.diagnostics.push({ code: 'ANCHOR_PAGE_CROSSING', severity: 'critical', sourceId: decoration.id, pageIndex: page.index, region, message: 'Section decoration crosses its page’s printable boundary. Move or resize it before printing.' })
      }
    }
  }
}
