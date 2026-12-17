import {traceInteraction} from '../../services/interaction-trace'
import {useCanvasUnit,useTouchInput} from './mobile-editor'
import {cameraOwnsGesture,useCanvasGestureCancel} from './canvas-gesture'
import {useDroppable} from '@dnd-kit/core'
import { memo, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { orderedDecorations } from '../../domain/template/validation'
import type { DecorationDefinition } from '../../domain/template/model'
import type { Box, ResolvedPage,ResolvedDocument } from '../../document/model'
import { decorationPlacements } from '../../document/decoration-geometry'
import { ResolvedPageSvg, SvgPrimitive } from '../../components/ResolvedPageSvg'
import {primitiveProjection} from '../../editor/primitive-projection'
import { snapBox, transformDecoration } from '../../editor/design-geometry'
import {RESIZE_HANDLES,resizeBox,resizeCursor,type ResizeHandle} from '../../editor/resize-geometry'
import {rotatedBounds} from '../../document/transforms'
import type {SelectionProjection} from './SelectionOverlay'
import {CanvasTextEditor} from './CanvasTextEditor'
import {LayoutAids} from './LayoutAids'
import { CanvasContext } from './canvas-context'
import {StructuredBlock,type StructuredProjection} from './StructuredBlock'
const Paper=memo(ResolvedPageSvg)
const SelectionOverlay=lazy(()=>import('./SelectionOverlay').then(module=>({default:module.SelectionOverlay})))
// Event/RAF instrumentation only; never called while deriving rendered geometry.
const interactionTime=()=>performance.now()
export function CanvasPage({page,pages=[page],pending=false,fontId='noto-sans-latin-regular',document,flowTopMm=18,readOnly=false}:{readOnly?:boolean;fontId?:string;page:ResolvedPage;pages?:readonly ResolvedPage[];pending?:boolean;document?:ResolvedDocument;flowTopMm?:number}) {
  const textPlacement=useRef<null|{x:number;y:number;clientX:number;clientY:number}>(null)
  const pointerSelecting=useRef(false)
  const inherited=useContext(CanvasContext),context=readOnly?null:inherited, svg=useRef<SVGGElement>(null)
  const {setNodeRef}=useDroppable({id:`page-drop:${page.index}`,data:{pageIndex:page.index,getSvg:()=>svg.current?.ownerSVGElement},disabled:!context||context.blocked})
  useEffect(()=>{if(document&&!pending&&page.index===0)context?.resolved(document,flowTopMm)},[document,pending,page.index,context,flowTopMm])
  const [ghost,setGhost]=useState<Box|null>(null), [guides,setGuides]=useState<{axis:'x'|'y';position:number}[]>([])
  const getRoot=useCallback(()=>svg.current?.closest<HTMLDivElement>('.interactive-paper')??null,[])
  const touch=useTouchInput(),unit=useCanvasUnit(getRoot,!!context)
  const [selectionProjection,setSelectionProjection]=useState<SelectionProjection|null>(null)
  const [structuredProjection,setStructuredProjection]=useState<StructuredProjection|null>(null)
  const [editingId,setEditingId]=useState<string|null>(null)
  const [activeKey,setActiveKey]=useState('')
  const [paintBasis,setPaintBasis]=useState<{page:ResolvedPage;before:Box;start:Box}|null>(null)
  const [handoff,setHandoff]=useState<{page:ResolvedPage;before:Box;after:Box;expected:DecorationDefinition;started:number}|null>(null)
  const gesture=useRef<null|{pointerId?:number;start:Box;box:Box;origin:Box;paintBefore:Box;page:ResolvedPage;clientX:number;clientY:number;scale:number;resize:boolean;handle:ResizeHandle;inputX:number;inputY:number;key:string;id:string;expected:DecorationDefinition}>(null)
  const designKey=JSON.stringify(context?.design)
  const latest=useRef(context)
  const metrics=useRef({count:0,moveTotalMs:0,maxMoveMs:0,commandMs:0,optimisticFrameMs:0,resolvedFrameMs:0})
  useEffect(()=>{
    if(!handoff||page===handoff.page)return
    const frame=requestAnimationFrame(()=>{
      metrics.current.resolvedFrameMs=interactionTime()-handoff.started
      svg.current?.setAttribute('data-pointer-metrics',JSON.stringify(metrics.current))
      setHandoff(current=>current===handoff?null:current)
    })
    return()=>cancelAnimationFrame(frame)
  },[handoff,page])
  useEffect(()=>{latest.current=context})
  useEffect(()=>{
    const cancel=()=>{gesture.current=null;setGhost(null);setGuides([]);latest.current?.gesture(false,`decoration:${page.index}`)}
    const unload=(event:BeforeUnloadEvent)=>{if(gesture.current){event.preventDefault();event.returnValue=''}}
    window.addEventListener('blur',cancel);window.addEventListener('resize',cancel);window.addEventListener('beforeunload',unload)
    return ()=>{if(gesture.current)latest.current?.gesture(false,`decoration:${page.index}`);gesture.current=null;window.removeEventListener('blur',cancel);window.removeEventListener('resize',cancel);window.removeEventListener('beforeunload',unload)}
  },[page.index])
  useEffect(()=>{if(gesture.current&&(context?.blocked||gesture.current.key!==designKey)){gesture.current=null;setTimeout(()=>{setGhost(null);setGuides([]);latest.current?.gesture(false,`decoration:${page.index}`)},0)}},[designKey,context?.blocked,page.index])
  useEffect(()=>{const viewport=getRoot()?.closest('.canvas-viewport');const edit=()=>{const current=latest.current;const element=current?.design.decorations.find(value=>'decoration:'+value.id===current.selection);if(current?.selectionPage===page.index&&element?.kind==='text'&&!element.locked&&!current?.blocked)setEditingId(element.id)};viewport?.addEventListener('forma:edit-selected-text',edit);return()=>viewport?.removeEventListener('forma:edit-selected-text',edit)},[getRoot,page.index])
  const selected=context?.design.decorations.find(element=>`decoration:${element.id}`===context.selection)
  const design=context?.design
  const placements=useMemo(()=>design?orderedDecorations(design).filter(element=>element.visible).flatMap(element=>decorationPlacements(element,pages).filter(placement=>placement.pageIndex===page.index).map(placement=>({...placement,element}))):[],[design,pages,page.index])
  const keyboardPage=selected?decorationPlacements(selected,pages)[0]?.pageIndex:undefined
  const selectedPlacement=placements.find(value=>value.element.id===selected?.id)
  const finish=(commit:boolean,reason=commit?'release':'cancel')=>{
    svg.current?.setAttribute('data-pointer-metrics',JSON.stringify(metrics.current))
    const active=gesture.current;if(active)traceInteraction(commit?'release':'cancel',{reason,pointerId:active.pointerId,x:active.box.x,y:active.box.y});gesture.current=null;setGhost(null);setGuides([]);context?.gesture(false,`decoration:${page.index}`)
    if(commit&&!cameraOwnsGesture(svg.current)&&active&&context&&!context.blocked&&active.key===JSON.stringify(context.design)&&JSON.stringify(active.box)!==JSON.stringify(active.start)) {
      const started=interactionTime(),decoration=transformDecoration(active.expected,active.origin,active.box)
      if(JSON.stringify(decoration)===JSON.stringify(active.expected)){traceInteraction('noop',{pointerId:active.pointerId});return}
      const accepted=context.command({kind:'transform-decoration',expected:active.expected,decoration},active.resize?'Resize element':'Move element')
      metrics.current.commandMs=interactionTime()-started
      if(accepted){
        setHandoff({page,before:active.page===page?active.paintBefore:active.start,after:active.box,expected:decoration,started})
        requestAnimationFrame(()=>{metrics.current.optimisticFrameMs=interactionTime()-started;svg.current?.setAttribute('data-pointer-metrics',JSON.stringify(metrics.current))})
      }
    }
  }
  useCanvasGestureCancel(getRoot,()=>{textPlacement.current=null;finish(false)})
  if(!context) return <Paper page={page} fontId={fontId}/>
  const compatibleHandoff=handoff&&handoff.expected.anchor.kind==='page'&&selected?.id===handoff.expected.id&&handoff.page===page&&JSON.stringify(context.design.decorations.find(element=>element.id===handoff.expected.id))===JSON.stringify(handoff.expected)
  const blocked=context.blocked||(pending&&!compatibleHandoff)
  const update=(dx:number,dy:number,alt:boolean,shift:boolean)=>{
    const active=gesture.current;if(!active)return
    active.inputX=dx;active.inputY=dy
    let box={...active.start}
    if(active.resize)box=resizeBox(active.start,dx,dy,active.handle,active.expected.rotation??0,shift||active.expected.aspectLocked)
    else {box.x+=dx;box.y+=dy}
    const targets=[{x:0,y:0,width:page.width,height:page.height},...(page.printableBox?[page.printableBox]:[]),...page.sections,...placements.filter(value=>value.element.id!==active.id).map(value=>rotatedBounds(value.box,value.element.rotation?{degrees:value.element.rotation,cx:value.box.x+value.box.width/2,cy:value.box.y+value.box.height/2}:undefined))]
    if(context.settings.snapping){for(const guide of context.settings.guides)targets.push(guide.axis==='x'?{x:guide.mm,y:0,width:0,height:297}:{x:0,y:guide.mm,width:210,height:0});if(context.settings.grid)targets.push({x:Math.round(box.x/context.settings.gridMm)*context.settings.gridMm,y:Math.round(box.y/context.settings.gridMm)*context.settings.gridMm,width:0,height:0})}
    const rotation=active.expected.rotation??0
    const candidate=!active.resize&&rotation?rotatedBounds(box,{degrees:rotation,cx:box.x+box.width/2,cy:box.y+box.height/2}):box
    const snapped=alt||!context.settings.snapping||(active.resize&&((active.expected.rotation??0)!==0||active.handle.x!==1||active.handle.y!==1))?{box:candidate,guides:[]}:snapBox(candidate,targets,7*active.scale,active.resize)
    if(!active.resize&&rotation)snapped.box={...box,x:box.x+snapped.box.x-candidate.x,y:box.y+snapped.box.y-candidate.y}
    if(active.resize&&(shift||active.expected.aspectLocked)){snapped.box.height=snapped.box.width*active.start.height/active.start.width;snapped.guides=snapped.guides.filter(guide=>guide.axis==='x')}
    if(snapped.box.width<=0||snapped.box.height<=0)return
    traceInteraction('projection',{pointerId:active.pointerId,x:snapped.box.x,y:snapped.box.y,width:snapped.box.width,height:snapped.box.height});active.box=snapped.box;setGhost(snapped.box);setGuides(snapped.guides)
  }
  const begin=(resize:boolean,x=0,y=0,element=selected,handle=RESIZE_HANDLES[7]!,pointerId?:number)=>{
    const placement=placements.find(value=>value.element.id===element?.id)
    if(cameraOwnsGesture(svg.current)||blocked||!element||element.locked||!placement||(pending&&element.id!==handoff?.expected.id))return
    gesture.current={pointerId,start:placement.box,box:placement.box,origin:placement.origin,paintBefore:compatibleHandoff?handoff!.before:placement.box,page,clientX:x,clientY:y,scale:page.width/(svg.current?.ownerSVGElement?.getBoundingClientRect().width??page.width),resize,handle,inputX:0,inputY:0,key:JSON.stringify(context.design),id:element.id,expected:element}
    traceInteraction('start',{pointerId,x,y,scale:gesture.current.scale,fullscreen:!!window.document.fullscreenElement})
    setPaintBasis({page,before:compatibleHandoff?handoff!.before:placement.box,start:placement.box})
    setGhost(placement.box)
    setActiveKey(designKey)
    context.gesture(true,`decoration:${page.index}`)
    metrics.current={count:0,moveTotalMs:0,maxMoveMs:0,commandMs:0,optimisticFrameMs:0,resolvedFrameMs:0}
  }
  const visibleGhost=activeKey===designKey&&!blocked?ghost:null
  const visibleHandoff=handoff&&page===handoff.page&&!context.blocked&&JSON.stringify(context.design.decorations.find(element=>element.id===handoff.expected.id))===JSON.stringify(handoff.expected)?handoff:null
  const transient=visibleGhost&&selectedPlacement?{before:paintBasis?.page===page?paintBasis.before:paintBasis?.start??selectedPlacement.box,after:visibleGhost,expected:selectedPlacement.element}:visibleHandoff
  const external=selectionProjection?.page===page&&!context.blocked&&selectionProjection.key===designKey?selectionProjection:null
  const externalDecorations=external?.objects.flatMap(object=>{
    if(!object.decoration)return []
    const value=external.values.get(object.key)!;const after=value.box,before=object.box
    return [{sourceId:object.id,content:<g data-selection-projection={object.id} pointerEvents="none" transform={primitiveProjection(before,after,value.rotation,object.decoration.kind==='text')}>{page.primitives.filter(p=>p.decoration&&p.sourceId===object.id).map(p=><SvgPrimitive p={{...p,rotation:undefined}} key={p.id}/>)}</g>}]
  })
  const externalSections=external?.objects.flatMap(object=>{if(object.decoration)return [];const value=external.values.get(object.key)!,sources=page.primitives.filter(p=>!p.decoration&&document?.structuredOwners?.[p.id]===object.id);return [{id:object.id,primitiveIds:sources.map(p=>p.id),content:<g pointerEvents="none" transform={`translate(${value.box.x-object.box.x} ${value.box.y-object.box.y})`}>{sources.map(p=><SvgPrimitive p={p} key={p.id}/>)}</g>}]})
  const box=visibleGhost??visibleHandoff?.after??selectedPlacement?.box
  return <div ref={setNodeRef} className="interactive-paper" data-tool={context.tool} onPointerUp={event=>{const point=textPlacement.current;textPlacement.current=null;if(point&&!cameraOwnsGesture(event.currentTarget)&&Math.hypot(event.clientX-point.clientX,event.clientY-point.clientY)<6)context.insert('text',{x:point.x,y:point.y},page.index)}} onPointerCancel={()=>{textPlacement.current=null}} onPointerDown={event=>{if(!cameraOwnsGesture(event.currentTarget)&&!blocked&&event.button===0&&!event.currentTarget.closest('.canvas-viewport[data-pan=true]')&&event.target instanceof Element&&event.target.closest('svg')&&!event.target.closest('.canvas-interaction')){if(context.tool==='text'){const bounds=svg.current!.ownerSVGElement!.getBoundingClientRect();const point={x:(event.clientX-bounds.x)*210/bounds.width,y:(event.clientY-bounds.y)*297/bounds.height};if(event.pointerType==='touch')textPlacement.current={...point,clientX:event.clientX,clientY:event.clientY};else context.insert('text',point,page.index)}else context.select('none')}}} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))finish(false)}}>
    <Paper page={page} fontId={fontId} transientDecorations={externalDecorations} transientSections={externalSections?.length?externalSections:structuredProjection?.page===page&&!context.blocked&&structuredProjection.layoutKey===JSON.stringify(context.design.layout)?[structuredProjection]:undefined} transientDecoration={transient?{sourceId:transient.expected.id,content:<g data-transient-placement={visibleGhost?'gesture':'handoff'} pointerEvents="none" transform={primitiveProjection(transient.before,transient.after,transient.expected.rotation??0,transient.expected.kind==='text')}>{page.primitives.filter(p=>p.decoration&&p.sourceId===transient.expected.id).map(p=><SvgPrimitive key={p.id} p={{...p,rotation:undefined}}/>)}</g>}:undefined} interactive><g ref={svg} className="canvas-interaction" role="group" aria-label={`Design canvas page ${page.index+1}`}
      onPointerMove={event=>{const active=gesture.current;if(active&&(active.pointerId===undefined||active.pointerId===event.pointerId)&&(event.buttons||event.pointerType==='touch')){if(event.pointerType==='touch'&&Math.hypot(event.clientX-active.clientX,event.clientY-active.clientY)<4)return;const started=interactionTime();update((event.clientX-active.clientX)*active.scale,(event.clientY-active.clientY)*active.scale,event.altKey,event.shiftKey);const elapsed=interactionTime()-started;metrics.current.count++;metrics.current.moveTotalMs+=elapsed;metrics.current.maxMoveMs=Math.max(metrics.current.maxMoveMs,elapsed)}}}
      onPointerUp={event=>{if(gesture.current?.pointerId===undefined||gesture.current.pointerId===event.pointerId)finish(true)}} onPointerCancel={()=>finish(false,'pointercancel')} onLostPointerCapture={()=>finish(false,'capture-lost')}
      onKeyDown={event=>{
        if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'&&gesture.current){event.preventDefault();event.stopPropagation();finish(false);return}
        if(event.key==='Escape'){if(context.tool==='text')context.setTool('select');event.preventDefault();const active=gesture.current;finish(false);if(!active)context.select('none');return}
        if(event.key==='Tab'){finish(false);return}
        if(event.key==='Enter'||event.key===' '){event.preventDefault();if(gesture.current)finish(true);else begin(event.target instanceof Element&&event.target.getAttribute('data-resize')==='true',0,0,selected,RESIZE_HANDLES[Number(event.target instanceof Element?event.target.getAttribute('data-handle')??7:7)]!);return}
        const direction=event.key==='ArrowLeft'?[-1,0]:event.key==='ArrowRight'?[1,0]:event.key==='ArrowUp'?[0,-1]:event.key==='ArrowDown'?[0,1]:null
        if(direction&&gesture.current){event.preventDefault();const active=gesture.current,step=event.shiftKey?10:1;const dx=active.inputX,dy=active.inputY;update(dx+direction[0]!*step,dy+direction[1]!*step,true,false)}
      }}>
      {page.sections.map(section=>design?.layout?.mode==='freeform'&&document?<StructuredBlock key={`${section.sectionId}:${section.fragmentIndex}`} section={section} page={page} document={document} pending={pending} project={setStructuredProjection}/>:<rect key={`${section.sectionId}:${section.fragmentIndex}`} {...section} className="canvas-section-hit" role="button" tabIndex={0} data-selection={`section:${section.sectionId}`} data-page={page.index} onDoubleClick={()=>{const definition=design?.sections.find(value=>value.id===section.sectionId.replace(/:totals$/,''));if(definition)context.editContent?.(definition.kind)}} aria-label={`Select section ${section.sectionId}`} aria-pressed={context.selection===`section:${section.sectionId}`} onClick={()=>context.select(`section:${section.sectionId}`)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();context.select(`section:${section.sectionId}`)}}}/>)}
      {placements.map(({element,box})=><rect key={element.id} {...box} className="canvas-element-hit" vectorEffect="non-scaling-stroke" strokeWidth={touch&&!element.locked?Math.max(0,44-Math.min(box.width,box.height)*unit):undefined} data-locked={element.locked} transform={element.rotation?`rotate(${element.rotation} ${box.x+box.width/2} ${box.y+box.height/2})`:undefined} role="button" tabIndex={element.anchor.kind==='page'&&element.anchor.scope==='all'&&page.index>0?-1:0} onDoubleClick={event=>{if(element.kind==='text'&&!element.locked&&!blocked){event.preventDefault();setEditingId(element.id)}}} data-selection={`decoration:${element.id}`} data-page={page.index} aria-label={`Select ${element.name}${element.locked?' (locked)':''}`} aria-pressed={context.selections.includes(`decoration:${element.id}`)} onFocus={event=>{if(!pointerSelecting.current&&event.currentTarget.matches(':focus-visible'))context.select(`decoration:${element.id}`,false,page.index)}} onPointerDown={event=>{if(cameraOwnsGesture(event.currentTarget)||blocked||event.button!==0)return;context.select(`decoration:${element.id}`,event.shiftKey,page.index);pointerSelecting.current=true;event.currentTarget.focus({preventScroll:true});pointerSelecting.current=false;if(event.shiftKey||context.selections.length>1||(event.pointerType==='touch'&&(!context.selections.includes('decoration:'+element.id)||context.touchMode==='resize'||context.touchMode==='rotate')))return;begin(false,event.clientX,event.clientY,element,RESIZE_HANDLES[7]!,event.pointerId);event.currentTarget.setPointerCapture(event.pointerId)}}/>)}
      {box&&selected&&<g className="canvas-selection" pointerEvents="none"><rect {...box} transform={selected.rotation?`rotate(${selected.rotation} ${box.x+box.width/2} ${box.y+box.height/2})`:undefined}/>{guides.map(guide=><line key={guide.axis} x1={guide.axis==='x'?guide.position:0} x2={guide.axis==='x'?guide.position:page.width} y1={guide.axis==='y'?guide.position:0} y2={guide.axis==='y'?guide.position:page.height}/>)}</g>}
      {box&&selected&&!selected.locked&&context.selections.length<=1&&(!touch||context.touchMode==='resize')&&<g transform={selected.rotation?`rotate(${selected.rotation} ${box.x+box.width/2} ${box.y+box.height/2})`:undefined}>{RESIZE_HANDLES.map((handle,index)=>{
        if(touch&&(box.width*unit<88||box.height*unit<88)&&index!==7)return null
        const hit=touch?44/unit:4,x=box.x+(handle.x+1)*box.width/2-2,y=box.y+(handle.y+1)*box.height/2-2
        return <g key={handle.name}><rect x={x} y={y} width={4} height={4} className="canvas-resize-mark" pointerEvents="none"/><rect data-resize="true" data-handle={index} x={x+2-hit/2} y={y+2-hit/2} width={hit} height={hit} className="canvas-resize" style={{cursor:resizeCursor(handle,selected.rotation)}} vectorEffect="non-scaling-stroke" role="button" tabIndex={page.index===keyboardPage?0:-1} aria-label={index===7?`Resize ${selected.name}`:`Resize ${selected.name} ${handle.name}`} onPointerDown={event=>{begin(true,event.clientX,event.clientY,selected,handle,event.pointerId);event.currentTarget.setPointerCapture(event.pointerId)}}/></g>
      })}</g>}
    </g><LayoutAids page={page}/>{editingId&&placements.filter(placement=>placement.element.id===editingId&&placement.element.kind==='text').map(placement=><CanvasTextEditor key={placement.element.id} element={placement.element as Extract<DecorationDefinition,{kind:'text'}>} box={placement.box} close={()=>{setEditingId(null);context.gesture(false,'text');requestAnimationFrame(()=>svg.current?.querySelector<SVGElement>(`[data-selection="decoration:${placement.element.id}"]`)?.focus({preventScroll:true}))}}/>)}</Paper>
    {document&&<Suspense fallback={null}><SelectionOverlay page={page} document={document} getRoot={getRoot} project={setSelectionProjection} pending={pending}/></Suspense>}
    {page.index===0&&<p className="canvas-help" role="status">{visibleGhost?'Positioning element. ':''}{touch?'Tap to select. Drag the selection to move. Pinch to zoom.':'Select an element, then drag. Keyboard: Enter, arrows (Shift for 10 mm), Enter to apply; Escape to cancel. Alt bypasses snapping. Resize using an edge or corner handle.'}</p>}
  </div>
}

