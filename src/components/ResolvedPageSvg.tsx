import { memo, useId, useMemo, type ReactNode } from 'react'
import type { Box, ResolvedPage, Shape, Primitive } from '../document/model'
import { PT_PER_MM } from '../document/model'
import { roundedRectanglePath } from '../document/vector-shapes'
export type TransientSection={id:string;primitiveIds:readonly string[];content:ReactNode}
export type TransientDecoration={sourceId:string;content:ReactNode}
export function SvgPrimitive({p,box=p}:{p:Primitive;box?:Box}) {
  if(p.rotation)return <g transform={`rotate(${p.rotation.degrees} ${p.rotation.cx} ${p.rotation.cy})`}><PaintPrimitive p={p} box={box}/></g>
  return <PaintPrimitive p={p} box={box}/>
}
function PaintPrimitive({p,box}:{p:Primitive;box:Box}) {
  const clip=useId()
  if(p.kind==='image')return <g opacity={p.opacity}><defs><clipPath id={clip}><rect x={p.clip.x} y={p.clip.y} width={p.clip.width} height={p.clip.height}/></clipPath></defs><image href={p.dataUrl} x={p.paint.x} y={p.paint.y} width={p.paint.width} height={p.paint.height} clipPath={`url(#${clip})`} preserveAspectRatio="none"/></g>
  if(p.kind==='text')return <text fontFamily={p.fontId} x={box.x} y={box===p?p.baseline:p.baseline+box.y-p.y} fontSize={p.fontSize/PT_PER_MM} fill={p.color} opacity={p.opacity}>{p.text}</text>
  const style={fill:p.fill===false?'none':p.color,opacity:p.opacity,stroke:p.stroke?.color,strokeWidth:p.stroke?.widthMm}
  if(p.cornerRadiusMm)return <path d={roundedRectanglePath(box.width,box.height,p.cornerRadiusMm)} transform={`translate(${box.x} ${box.y})`} {...style}/>
  return p.geometry==='ellipse'?<ellipse cx={box.x+box.width/2} cy={box.y+box.height/2} rx={box.width/2} ry={box.height/2} {...style}/>:<rect x={box.x} y={box.y} width={box.width} height={box.height} rx={p.cornerRadiusMm} {...style}/>
}

// Painter only: positions, wrapping, baselines and ordering come from the shared
// resolved page. The harness supplies ephemeral drag boxes and overlay children.
export function ResolvedPageSvg({ page, shapeBox, children, interactive=false,fontId='noto-sans-latin-regular',transientDecoration,transientDecorations,transientSections }: {
  page: ResolvedPage; shapeBox?: (shape: Shape) => Box; children?: ReactNode; interactive?:boolean;fontId?:string;transientDecoration?:TransientDecoration;transientDecorations?:readonly TransientDecoration[];transientSections?:readonly TransientSection[]
}) {
  return <svg viewBox={`0 0 ${page.width} ${page.height}`} style={fontId==='noto-sans-latin-regular'?undefined:{fontFamily:fontId}} role={interactive?'group':'img'} aria-label={`Invoice page ${page.index + 1}`}>
    {page.background?.length===9&&<rect width={page.width} height={page.height} fill="white"/>}
    <rect width={page.width} height={page.height} fill={page.background ?? 'white'}/>
    <PagePrimitives page={page} shapeBox={shapeBox} transientDecoration={transientDecoration} transientDecorations={interactive?transientDecorations:undefined} transientSections={interactive?transientSections:undefined}/>
    {children}
  </svg>
}

const PagePrimitives=memo(function PagePrimitives({page,shapeBox,transientDecoration,transientDecorations,transientSections}:{page:ResolvedPage;shapeBox?:(shape:Shape)=>Box;transientDecoration?:TransientDecoration;transientDecorations?:readonly TransientDecoration[];transientSections?:readonly TransientSection[]}) {
  // Keep every unaffected primitive's React element stable during pointer updates.
  const nodes=useMemo(()=>page.primitives.map(p => {
      if (p.kind === 'shape') {
        const box = shapeBox?.(p) ?? p
        return <SvgPrimitive key={p.id} p={p} box={box}/>
      }
      return <SvgPrimitive key={p.id} p={p}/>
    }),[page,shapeBox])
  const decorations=transientDecoration?[transientDecoration,...transientDecorations??[]]:transientDecorations??[]
  if(!decorations.length&&!transientSections?.length)return <>{nodes}</>
  return <>{page.primitives.map((p,index)=>{
    const section=!p.decoration?transientSections?.find(section=>section.primitiveIds.includes(p.id)):undefined
    if(section){if(section.primitiveIds[0]!==p.id)return null;return <g key={`section:${section.id}`}>{section.content}</g>}
    const decoration=p.decoration?decorations.find(decoration=>decoration.sourceId===p.sourceId):undefined
    if(decoration){
      if(index!==page.primitives.findIndex(value=>value.decoration&&value.sourceId===decoration.sourceId))return null
      // Replace at the original draw position, preserving background/foreground
      // and z-order. Flow content can never be a transient decoration target.
      return <g key={`transient:${p.id}`}>{decoration.content}</g>
    }
    return nodes[index]
  })}</>
})
