import type {Box} from '../document/model'

// Editing-only paint. Text keeps its measured glyph metrics while the frame
// changes; the shared resolver wraps it at release. Never used by PDF export.
export function primitiveProjection(before:Box,after:Box,rotation:number,text=false):string{
  const center=`translate(${after.x+after.width/2} ${after.y+after.height/2}) rotate(${rotation})`
  return text
    ?`${center} translate(${-after.x-after.width/2} ${-after.y-after.height/2}) translate(${after.x-before.x} ${after.y-before.y})`
    :`${center} scale(${after.width/before.width} ${after.height/before.height}) translate(${-before.x-before.width/2} ${-before.y-before.height/2})`
}
