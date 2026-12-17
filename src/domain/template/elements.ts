import type { DecorationDefinition, DesignSnapshotV2 } from './model'
export const elementNames={rectangle:'Rectangle',square:'Square',ellipse:'Ellipse',circle:'Circle',rounded:'Rounded rectangle',divider:'Line',dashed:'Dashed line',text:'Text',heading:'Heading',body:'Body text',caption:'Caption',background:'Page background',watermark:'Watermark'} as const
export type ElementPreset=keyof typeof elementNames
export function createElement(preset:ElementPreset,id:string,design:DesignSnapshotV2):DecorationDefinition {
  const base={id,name:elementNames[preset],visible:true,locked:preset==='background',xMm:0,yMm:180,width:{mode:'fixed' as const,mm:40},height:{mode:'fixed' as const,mm:20},anchor:{kind:'page' as const,scope:'first' as const,referenceBox:'printable' as const},layer:'background' as const,zIndex:0}
  if(preset==='heading'||preset==='body'||preset==='caption')return {...base,kind:'text',text:preset==='heading'?'Heading':preset==='body'?'Your text':'Caption',typography:{...design.typography,fontSizePt:preset==='heading'?20:preset==='body'?10:8},alignment:'start',layer:'foreground',width:{mode:'fixed',mm:preset==='caption'?80:100},height:{mode:'fixed',mm:preset==='heading'?16:24}}
  if(preset==='text'||preset==='watermark')return {...base,kind:'text',text:preset==='watermark'?'DRAFT':'Your text',typography:{...design.typography,fontSizePt:preset==='watermark'?32:12},alignment:'start',...(preset==='watermark'?{width:{mode:'fixed',mm:60},opacity:0.15,anchor:{kind:'page',scope:'all',referenceBox:'printable'}}:{})}
  if(preset==='divider'||preset==='dashed')return {...base,kind:'divider',height:{mode:'fixed',mm:2},color:'#a4aa9b',thicknessMm:0.5,orientation:'horizontal',...(preset==='dashed'?{dashMm:3}:{})}
  if(preset==='background')return {...base,kind:'rectangle',xMm:0,yMm:0,width:{mode:'reference',ratio:1,insetMm:0},height:{mode:'reference',ratio:1,insetMm:0},anchor:{kind:'page',scope:'all',referenceBox:'page'},fill:'#f5f3ee'}
  return {...base,kind:preset==='ellipse'||preset==='circle'?'ellipse':'rectangle',height:{mode:'fixed',mm:preset==='circle'||preset==='square'?40:20},fill:'#a4aa9b',...(preset==='rounded'?{cornerRadiusMm:4}:{})}
}
