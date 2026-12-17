import type {Box} from '../document/model'
export type ResizeHandle={x:-1|0|1;y:-1|0|1;name:string}
export const RESIZE_HANDLES:ResizeHandle[]=[{x:-1,y:-1,name:'top left'},{x:0,y:-1,name:'top'},{x:1,y:-1,name:'top right'},{x:-1,y:0,name:'left'},{x:1,y:0,name:'right'},{x:-1,y:1,name:'bottom left'},{x:0,y:1,name:'bottom'},{x:1,y:1,name:'bottom right'}]
export function resizeCursor(handle:ResizeHandle,rotation=0){const angle=Math.atan2(handle.y,handle.x)*180/Math.PI+rotation;return ['ew-resize','nwse-resize','ns-resize','nesw-resize'][((Math.round(angle/45)%4)+4)%4]}
export function resizeBox(start:Box,dx:number,dy:number,handle:ResizeHandle,rotation=0,aspect=false):Box {
  const a=rotation*Math.PI/180,c=Math.cos(a),s=Math.sin(a),localX=dx*c+dy*s,localY=-dx*s+dy*c
  let width=start.width+handle.x*localX,height=start.height+handle.y*localY
  if(aspect){if(handle.x!==0)height=width*start.height/start.width;else width=height*start.width/start.height}
  const shiftX=handle.x*(width-start.width)/2,shiftY=handle.y*(height-start.height)/2
  return {x:start.x+start.width/2+shiftX*c-shiftY*s-width/2,y:start.y+start.height/2+shiftX*s+shiftY*c-height/2,width,height}
}
