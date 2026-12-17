import { PDFDocument, rgb, pushGraphicsState,popGraphicsState,concatTransformationMatrix,rectangle,clip,endPath,type PDFImage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { roundedRectanglePath } from './vector-shapes'
import { paintOpacity } from './color-opacity'
import { PT_PER_MM, type ResolvedDocument } from './model'
import { canExport, type ExportReview } from '../editor/review'

function color(hex: string) { return rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255) }
export async function exportPdf(document: ResolvedDocument, fontBytes: Uint8Array, review: ExportReview): Promise<Uint8Array> {
  if (!canExport(document, review)) throw new Error('Resolve document errors or acknowledge critical warnings for this revision before export.')
  if(document.fontId!=='noto-sans-latin-regular'){const {loadDesignFont}=await import('./font-resources');fontBytes=(await loadDesignFont(document.fontId)).bytes!}
  const pdf = await PDFDocument.create()
  pdf.registerFontkit(fontkit)
  const font = await pdf.embedFont(fontBytes, { subset: true, features: { liga: false, clig: false, kern: false } })
  const fonts=new Map([[document.fontId,font]])
  const ids=new Set(document.pages.flatMap(page=>page.primitives.flatMap(p=>p.kind==='text'&&p.fontId?[p.fontId]:[])))
  for(const id of ids)if(!fonts.has(id)){const {loadDesignFont}=await import('./font-resources');const bytes=(await loadDesignFont(id)).bytes;if(!bytes)throw new Error('Font bytes unavailable.');fonts.set(id,await pdf.embedFont(bytes,{subset:true,features:{liga:false,clig:false,kern:false}}))}
  const images=new Map<string,PDFImage>()
  pdf.setTitle(document.invoice ? `Invoice ${document.invoice.invoiceNumber}` : 'Forma — sample invoice')
  pdf.setCreator(document.invoice ? 'Forma' : 'Forma rendering feasibility spike')
  if (document.invoice) {
    pdf.setAuthor(document.invoice.sellerName)
    pdf.setSubject(`Invoice for ${document.invoice.clientName}`)
  }
  for (const resolved of document.pages) {
    const page = pdf.addPage([resolved.width * PT_PER_MM, resolved.height * PT_PER_MM])
    if (resolved.background) page.drawRectangle({ x: 0, y: 0, width: resolved.width * PT_PER_MM, height: resolved.height * PT_PER_MM, color: color(resolved.background),opacity:paintOpacity(resolved.background) })
    for (const p of resolved.primitives) {
      if(p.rotation){
        const angle=-p.rotation.degrees*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),x=p.rotation.cx*PT_PER_MM,y=(resolved.height-p.rotation.cy)*PT_PER_MM
        page.pushOperators(pushGraphicsState(),concatTransformationMatrix(c,s,-s,c,x-c*x+s*y,y-s*x-c*y))
      }
      if(p.kind==='image'){
        let image=images.get(p.resourceId)
        if(!image){image=p.dataUrl.startsWith('data:image/png')?await pdf.embedPng(p.dataUrl):await pdf.embedJpg(p.dataUrl);images.set(p.resourceId,image)}
        page.pushOperators(pushGraphicsState(),rectangle(p.clip.x*PT_PER_MM,(resolved.height-p.clip.y-p.clip.height)*PT_PER_MM,p.clip.width*PT_PER_MM,p.clip.height*PT_PER_MM),clip(),endPath())
        page.drawImage(image,{x:p.paint.x*PT_PER_MM,y:(resolved.height-p.paint.y-p.paint.height)*PT_PER_MM,width:p.paint.width*PT_PER_MM,height:p.paint.height*PT_PER_MM,opacity:p.opacity})
        page.pushOperators(popGraphicsState())
      }else if (p.kind === 'shape') {
        const style = { color:p.fill === false ? undefined : color(p.color),opacity:paintOpacity(p.color,p.opacity),borderOpacity:paintOpacity(p.stroke?.color??'#000000',p.opacity), ...(p.stroke ? {borderColor:color(p.stroke.color),borderWidth:p.stroke.widthMm*PT_PER_MM} : {}) }
        if (p.geometry === 'ellipse') page.drawEllipse({x:(p.x+p.width/2)*PT_PER_MM,y:(resolved.height-p.y-p.height/2)*PT_PER_MM,xScale:p.width/2*PT_PER_MM,yScale:p.height/2*PT_PER_MM,...style})
        else if (p.cornerRadiusMm) page.drawSvgPath(roundedRectanglePath(p.width*PT_PER_MM,p.height*PT_PER_MM,p.cornerRadiusMm*PT_PER_MM),{x:p.x*PT_PER_MM,y:(resolved.height-p.y)*PT_PER_MM,...style})
        else page.drawRectangle({ x: p.x * PT_PER_MM, y: (resolved.height - p.y - p.height) * PT_PER_MM, width: p.width * PT_PER_MM, height: p.height * PT_PER_MM, ...style })
      }
      else if (p.text) page.drawText(p.text, { x: p.x * PT_PER_MM, y: (resolved.height - p.baseline) * PT_PER_MM, size: p.fontSize, font:fonts.get(p.fontId??document.fontId)!, color: color(p.color), opacity:paintOpacity(p.color,p.opacity) })
      if(p.rotation)page.pushOperators(popGraphicsState())
    }
  }
  return pdf.save()
}
