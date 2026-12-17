import {expect,it} from 'vitest'
import {readFile} from 'node:fs/promises'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {renderToStaticMarkup} from 'react-dom/server'
import {createElement} from 'react'
import {ResolvedPageSvg} from '../components/ResolvedPageSvg'
import {exportPdf} from './pdf'
import {imagePlacement,imageClip} from './image-geometry'
import {PT_PER_MM,type ResolvedDocument,type Primitive} from './model'
it.each(['contain','cover'] as const)('paints %s crop, transparency and rotation consistently in SVG and PDF',async(fit)=>{
  const source=createCanvas(80,40),context=source.getContext('2d');context.fillStyle='#ff0000';context.fillRect(5,5,35,30);context.fillStyle='rgba(0,0,255,0.5)';context.fillRect(40,5,35,30)
  const dataUrl=`data:image/png;base64,${source.toBuffer('image/png').toString('base64')}`,box={x:30,y:30,width:50,height:30}
  const crop={x:0.2,y:0.2,width:0.6,height:0.4}
  const image:Primitive={kind:'image',id:'image',sourceId:'image',resourceId:'a'.repeat(64),dataUrl,...box,paint:imagePlacement(box,80,40,fit,crop),clip:imageClip(box,80,40,fit,crop),opacity:0.6,rotation:{degrees:20,cx:55,cy:45},decoration:true,layer:'foreground'}
  const document:ResolvedDocument={schemaVersion:1,fixtureId:'image-parity',fontId:'noto-sans-latin-regular',diagnostics:[],pages:[{index:0,width:210,height:297,sections:[],primitives:[image]}]}
  const svg=renderToStaticMarkup(createElement(ResolvedPageSvg,{page:document.pages[0]!})).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" width="840" height="1188" ')
  const expected=createCanvas(840,1188),expectedContext=expected.getContext('2d');expectedContext.drawImage(await loadImage(Buffer.from(svg)),0,0)
  const font=new Uint8Array(await readFile('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'))
  const task=getDocument({data:await exportPdf(document,font,{revision:0,acknowledgedRevision:0}),useSystemFonts:false})
  try{const pdf=await task.promise,page=await pdf.getPage(1),actual=createCanvas(840,1188)
    // PDF.js's Node adapter accepts native canvas; its public declaration uses DOM canvas.
    await page.render({canvas:actual as unknown as HTMLCanvasElement,viewport:page.getViewport({scale:4/PT_PER_MM})}).promise
    const a=actual.getContext('2d').getImageData(0,0,840,1188).data,b=expectedContext.getImageData(0,0,840,1188).data
    let difference=0,samples=0
    for(let index=0;index<a.length;index+=4)if(a[index]!<245||a[index+1]!<245||b[index]!<245||b[index+1]!<245)for(let c=0;c<3;c++){difference+=Math.abs(a[index+c]!-b[index+c]!);samples++}
    expect(samples).toBeGreaterThan(500);expect(difference/samples).toBeLessThan(8)
  }finally{await task.destroy()}
})
