import type {Box} from './model'
export function imagePlacement(box:Box,width:number,height:number,fit:'contain'|'cover',crop={x:0,y:0,width:1,height:1}) {
  const sourceWidth=width*crop.width,sourceHeight=height*crop.height,scale=fit==='contain'?Math.min(box.width/sourceWidth,box.height/sourceHeight):Math.max(box.width/sourceWidth,box.height/sourceHeight)
  const visibleWidth=sourceWidth*scale,visibleHeight=sourceHeight*scale
  return {x:box.x+(box.width-visibleWidth)/2-width*crop.x*scale,y:box.y+(box.height-visibleHeight)/2-height*crop.y*scale,width:width*scale,height:height*scale}
}
// Contain letterboxes the selected crop, not the entire uncropped bitmap.
// Both painters consume this resolved clip; they never reconstruct crop geometry.
export function imageClip(box:Box,width:number,height:number,fit:'contain'|'cover',crop={x:0,y:0,width:1,height:1}):Box {
  if(fit==='cover')return box
  const sourceWidth=width*crop.width,sourceHeight=height*crop.height,scale=Math.min(box.width/sourceWidth,box.height/sourceHeight)
  const visibleWidth=sourceWidth*scale,visibleHeight=sourceHeight*scale
  return {x:box.x+(box.width-visibleWidth)/2,y:box.y+(box.height-visibleHeight)/2,width:visibleWidth,height:visibleHeight}
}
