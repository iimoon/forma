import {it,expect} from 'vitest'
import {createElement} from 'react'
import {readFile} from 'node:fs/promises'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs'
import {renderToStaticMarkup} from 'react-dom/server'
import {ResolvedPageSvg} from '../components/ResolvedPageSvg'
import {exportPdf} from './pdf'
import {PT_PER_MM,type ResolvedDocument,type Primitive} from './model'
import {rotatedBounds} from './transforms'
it('rasterizes ellipse, rounded outline and opacity consistently in shared SVG/PDF painters',async()=>{
  const shapes:Primitive[]=[{kind:'shape',id:'ellipse',sourceId:'ellipse',x:20,y:20,width:40,height:20,color:'#234567',geometry:'ellipse',decoration:true,layer:'foreground'},
    {kind:'shape',id:'rounded',sourceId:'rounded',x:20,y:60,width:40,height:20,color:'#23456780',cornerRadiusMm:4,opacity:0.5,stroke:{color:'#34567840',widthMm:1},decoration:true,layer:'foreground'},
    {kind:'shape',id:'outline',sourceId:'outline',x:20,y:100,width:40,height:20,color:'#234567',geometry:'ellipse',fill:false,stroke:{color:'#345678',widthMm:1},decoration:true,layer:'foreground'}]
  shapes[0]!.rotation={degrees:-28,cx:40,cy:30}
  shapes[1]!.rotation={degrees:17,cx:40,cy:70}
  const document:ResolvedDocument={schemaVersion:1,fixtureId:'vector-parity',fontId:'noto-sans-latin-regular',diagnostics:[],pages:[{index:0,width:210,height:297,sections:[],primitives:shapes}]}
  const svg=renderToStaticMarkup(createElement(ResolvedPageSvg,{page:document.pages[0]!})).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" width="840" height="1188" ')
  const expected=createCanvas(840,1188),context=expected.getContext('2d');context.drawImage(await loadImage(Buffer.from(svg)),0,0)
  const font=new Uint8Array(await readFile('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'))
  const task=getDocument({data:await exportPdf(document,font,{revision:0,acknowledgedRevision:0}),useSystemFonts:false})
  try {
    const pdf=await task.promise,page=await pdf.getPage(1),actual=createCanvas(840,1188)
    // PDF.js supports the Node canvas adapter at runtime; its public type names
    // the DOM canvas interface even when the Node adapter is selected.
    await page.render({canvas:actual as unknown as HTMLCanvasElement,viewport:page.getViewport({scale:4/PT_PER_MM})}).promise
    const a=actual.getContext('2d').getImageData(0,0,840,1188).data,b=context.getImageData(0,0,840,1188).data
    for(const shape of shapes){let difference=0,samples=0,colored=0
      const bounds=rotatedBounds(shape,shape.rotation)
      for(let y=Math.floor((bounds.y-1)*4);y<Math.ceil((bounds.y+bounds.height+1)*4);y++)for(let x=Math.floor((bounds.x-1)*4);x<Math.ceil((bounds.x+bounds.width+1)*4);x++){
        const index=(y*840+x)*4
        if(b[index]!<245||a[index]!<245){colored++;for(let c=0;c<3;c++){difference+=Math.abs(a[index+c]!-b[index+c]!);samples++}}
      }
      expect(colored).toBeGreaterThan(100);expect(difference/samples).toBeLessThan(8)
    }
  }finally{await task.destroy()}
})

