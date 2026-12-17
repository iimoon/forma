import type { Box } from '../document/model'
import type { DecorationDefinition } from '../domain/template/model'
export function transformDecoration(element:DecorationDefinition, origin:Box, box:Box):DecorationDefinition {
  const round=(value:number)=>Math.round(value*1000)/1000
  const dimension = (value:DecorationDefinition['width'], extent:number, reference:number):DecorationDefinition['width'] => value.mode === 'fixed' ? {mode:'fixed',mm:extent} : {...value,ratio:(extent+2*value.insetMm)/reference}
  return {...element,xMm:round(box.x-origin.x),yMm:round(box.y-origin.y),width:dimension(element.width,round(box.width),origin.width),height:dimension(element.height,round(box.height),origin.height)}
}
export function snapBox(box:Box, targets:readonly Box[], threshold:number, resize=false) {
  const result = {...box}, guides:{axis:'x'|'y';position:number}[]=[]
  for (const axis of ['x','y'] as const) {
    const size=axis==='x'?'width':'height', offsets=resize?[box[size]]:[0,box[size]/2,box[size]]
    let best=threshold, delta=0, guide:number|undefined
    for(const target of targets) for(const point of [target[axis],target[axis]+target[size]/2,target[axis]+target[size]]) for(const offset of offsets) {
      const difference=point-box[axis]-offset
      if(Math.abs(difference)<best) {best=Math.abs(difference);delta=difference;guide=point}
    }
    if(resize) result[size]+=delta; else result[axis]+=delta
    if(guide!==undefined) guides.push({axis,position:guide})
  }
  return {box:result,guides}
}
