import type { Box } from './model'
export type Rotation = { degrees:number; cx:number; cy:number }
export function rotatedBounds(box:Box,rotation?:Rotation):Box {
  if(!rotation||rotation.degrees===0)return box
  const angle=rotation.degrees*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle)
  const points=[[box.x,box.y],[box.x+box.width,box.y],[box.x,box.y+box.height],[box.x+box.width,box.y+box.height]].map(([x,y])=>({x:rotation.cx+(x!-rotation.cx)*c-(y!-rotation.cy)*s,y:rotation.cy+(x!-rotation.cx)*s+(y!-rotation.cy)*c}))
  const x=Math.min(...points.map(p=>p.x)),y=Math.min(...points.map(p=>p.y))
  return {x,y,width:Math.max(...points.map(p=>p.x))-x,height:Math.max(...points.map(p=>p.y))-y}
}
