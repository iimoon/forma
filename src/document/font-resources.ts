import regular from '@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url'
import variant0 from '@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff?url'
import variant1 from '@fontsource/noto-sans/files/noto-sans-latin-700-italic.woff?url'
import variant2 from '@fontsource/lora/files/lora-latin-700-normal.woff?url'
import variant3 from '@fontsource/lora/files/lora-latin-400-italic.woff?url'
import variant4 from '@fontsource/lora/files/lora-latin-700-italic.woff?url'
import semibold from '@fontsource/noto-sans/files/noto-sans-latin-600-normal.woff?url'
import italic from '@fontsource/noto-sans/files/noto-sans-latin-400-italic.woff?url'
import lora from '@fontsource/lora/files/lora-latin-400-normal.woff?url'
import {createTextMeasurer,type TextMeasurer} from './text'
const urls:Record<string,string>={'noto-sans-latin-regular':regular,'noto-sans-latin-bold':variant0,'noto-sans-latin-bold-italic':variant1,'lora-latin-bold':variant2,'lora-latin-italic':variant3,'lora-latin-bold-italic':variant4,'noto-sans-latin-semibold':semibold,'noto-sans-latin-italic':italic,'lora-latin-regular':lora}
const fonts=new Map<string,Promise<{bytes:Uint8Array;measurer:TextMeasurer}>>()
export async function loadDesignFont(id:string,fallback?:TextMeasurer){
  if(id==='noto-sans-latin-regular'&&fallback)return {measurer:fallback,bytes:null}
  if(!urls[id])throw new Error('Unsupported local font.')
  if(!fonts.has(id)){const pending=(async()=>{const response=await fetch(urls[id]!);if(!response.ok)throw new Error('The bundled font is unavailable offline.');const bytes=new Uint8Array(await response.arrayBuffer())
    if(typeof document!=='undefined'){const face=await new FontFace(id,new Uint8Array(bytes)).load();document.fonts.add(face)}
    return {bytes,measurer:createTextMeasurer(bytes,id)}
  })();fonts.set(id,pending);void pending.catch(()=>fonts.delete(id))}
  return fonts.get(id)!
}

export async function loadDesignFontSet(design:import('../domain/template/model').DesignSnapshotV2|undefined,fallback:TextMeasurer){
 const base=await loadDesignFont(design?.typography.fontId??fallback.fontId,fallback);
 if(!design)return base;
 const ids=new Set([design.typography.fontId,...design.sections.map(section=>section.typography.fontId),...design.decorations.flatMap(element=>element.kind==='text'?[element.typography.fontId]:[])]);
 const entries=await Promise.all([...ids].map(async id=>[id,(await loadDesignFont(id,ids.size===1?fallback:undefined)).measurer] as const));
 return {...base,measurer:{...base.measurer,faces:new Map(entries)}};
}
