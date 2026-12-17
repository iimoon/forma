import {expect,it,vi} from 'vitest'
import {readFile} from 'node:fs/promises'
import {createTextMeasurer} from './text'
import {resolveInvoice} from '../application/invoices/render-input'
import {realInvoice} from '../../tests/fixtures/real-invoices'
import {starterDesign} from '../domain/template/snapshots'
import {exportPdf} from './pdf'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
vi.mock('./font-resources',()=>({loadDesignFont:async(id:string)=>{
  const name=id.slice(0,id.indexOf('-latin-')+7)+(id.includes('bold')?'700': '400')+'-'+(id.includes('italic')?'italic':'normal')
  const family=id.startsWith('lora')?'lora':'noto-sans',bytes=new Uint8Array(await readFile(`node_modules/@fontsource/${family}/files/${name}.woff`))
  return {bytes,measurer:createTextMeasurer(bytes,id)}
}}))
it.each([1,50,200])('measures and embeds genuine independent faces at %i items without changing totals',async count=>{
  const {loadDesignFont}=await import('./font-resources'),regular=await loadDesignFont('noto-sans-latin-regular'),bold=await loadDesignFont('noto-sans-latin-bold'),italic=await loadDesignFont('noto-sans-latin-italic'),both=await loadDesignFont('noto-sans-latin-bold-italic')
  const faces=new Map([regular,bold,italic,both].map(face=>[face.measurer.fontId,face.measurer])),design=starterDesign('editorial','mixed-faces')
  design.sections.find(s=>s.kind==='seller')!.typography.fontId=bold.measurer.fontId as typeof design.typography.fontId
  design.sections.find(s=>s.kind==='client')!.typography.fontId=italic.measurer.fontId as typeof design.typography.fontId
  design.sections.find(s=>s.kind==='notes')!.typography.fontId=both.measurer.fontId as typeof design.typography.fontId
  const invoice=realInvoice(count),doc=resolveInvoice(invoice,{...regular.measurer,faces},design)
  expect(doc.diagnostics.filter(d=>d.severity==='error')).toEqual([])
  const seller=doc.pages.flatMap(p=>p.primitives).find(p=>p.kind==='text'&&p.sourceId==='seller')!
  expect(seller.kind==='text'&&seller.fontId).toBe(bold.measurer.fontId)
  if(seller.kind==='text')expect(seller.width).toBe(bold.measurer.width(seller.text,seller.fontSize))
  expect(resolveInvoice(invoice,regular.measurer,design).diagnostics.some(d=>d.code==='FONT_MISMATCH')).toBe(true)
  const bytes=await exportPdf(doc,regular.bytes!,{revision:7,acknowledgedRevision:7,documentKey:doc.exportKey,acknowledgedDocumentKey:doc.exportKey})
  const task=getDocument({data:bytes,useSystemFonts:false});try{const pdf=await task.promise,fonts=new Set<string>();let text='';for(let n=1;n<=pdf.numPages;n++){const page=await pdf.getPage(n);for(const item of(await page.getTextContent()).items)if('str'in item){fonts.add(item.fontName);text+=item.str+' ';if(seller.kind==='text'&&item.str===seller.text){expect(item.transform[4]).toBeCloseTo(seller.x*72/25.4,4);expect(item.transform[5]).toBeCloseTo((doc.pages[n-1]!.height-seller.baseline)*72/25.4,4);expect(item.width).toBeCloseTo(seller.width*72/25.4,2)}}}expect(fonts.size).toBe(4);expect(text).toContain('Harbor Design Studio');expect(text).toContain('TOTAL DUE');expect(pdf.numPages).toBe(doc.pages.length)}finally{await task.destroy()}
})

it.each(['lora-latin-bold','lora-latin-italic','lora-latin-bold-italic'] as const)('embeds genuine %s with the measured section identity',async id=>{
 const {loadDesignFont}=await import('./font-resources'),regular=await loadDesignFont('noto-sans-latin-regular'),face=await loadDesignFont(id),design=starterDesign('editorial','lora-style');design.sections.find(s=>s.kind==='notes')!.typography.fontId=id;
 const doc=resolveInvoice(realInvoice(1),{...regular.measurer,faces:new Map([[regular.measurer.fontId,regular.measurer],[id,face.measurer]])},design);
 expect(doc.diagnostics.filter(d=>d.severity==='error')).toEqual([]);expect(doc.pages.flatMap(p=>p.primitives).some(p=>p.kind==='text'&&p.fontId===id)).toBe(true);
 const pdf=await exportPdf(doc,regular.bytes!,{revision:7,acknowledgedRevision:7,documentKey:doc.exportKey,acknowledgedDocumentKey:doc.exportKey});expect(pdf.length).toBeGreaterThan(1000);
});
