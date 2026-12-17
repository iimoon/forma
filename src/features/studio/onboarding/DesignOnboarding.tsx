import * as Dialog from '@radix-ui/react-dialog'
import {autoUpdate,flip,offset,shift,size,useFloating,type VirtualElement} from '@floating-ui/react-dom'
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState,type RefObject} from 'react'
import {X} from 'lucide-react'
import {Button} from '../../../components/ui/button'
import {usePortalTarget} from '../../../components/ui/use-portal-target'
import {DESIGN_ONBOARDING_KEY,readDesignOnboarding,rememberDesignOnboarding,type DesignOnboardingPreference} from '../../../editor/design-onboarding'
import {shown,spotlightRect,tourTarget} from './targets'
import './onboarding.css'

type Props={root:RefObject<HTMLDivElement|null>;mobile:boolean;touch:boolean;template:boolean;blocked:boolean;readOnly:boolean;request:number;prepare:(step:number)=>void;capture:()=>()=>void;active:(value:boolean)=>void}
const headings=['Add something of your own.','Select first. Then move.','Give the page some room.','Properties, without guesswork.','Put things in order.','A clean look before you send.','Take the finished version.']
export function DesignOnboarding(props:Props){
 const {root,mobile,touch,template,blocked,readOnly,request}=props,portal=usePortalTarget()
 const [open,setOpen]=useState(false),[step,setStep]=useState(0),[target,setTarget]=useState<HTMLElement|null>(null),[rect,setRect]=useState<DOMRect|null>(null),[missing,setMissing]=useState(false)
 const handlers=useRef(props),state=useRef({open,step}),attempted=useRef(false),seenRequest=useRef(0),contacts=useRef(new Set<number>())
 const restore=useRef<(()=>void)|null>(null),focusBack=useRef<HTMLElement|null>(null),title=useRef<HTMLHeadingElement>(null),restoreFrame=useRef(0)
 useLayoutEffect(()=>{handlers.current=props;state.current={open,step}})
 const scope=()=>root.current?.closest<HTMLElement>('.invoice-editor,.template-studio')??null
 const eligible=()=>{
  const host=scope(),focused=document.activeElement
  return shown(root.current)&&host?.dataset.view==='design'&&!handlers.current.blocked&&!handlers.current.readOnly&&!contacts.current.size&&!host.querySelector('[data-object-gesture=true],[data-immersive=true]')&&!document.querySelector('[role=dialog],[role=alertdialog]')&&!(focused instanceof HTMLElement&&focused.matches('input,textarea,select,[contenteditable=true]'))
 }
 const finish=(status?:DesignOnboardingPreference['status'])=>{
  if(status)rememberDesignOnboarding(status)
  state.current.open=false;setOpen(false);restore.current?.();restore.current=null
  cancelAnimationFrame(restoreFrame.current)
  restoreFrame.current=requestAnimationFrame(()=>{restoreFrame.current=requestAnimationFrame(()=>{
   handlers.current.active(false)
   const fallback=Array.from(scope()?.querySelectorAll<HTMLElement>('[data-design-help],.mobile-design-tools button')??[]).find(shown)??root.current
   const next=shown(focusBack.current)?focusBack.current:fallback
   if(shown(next)){if(next===root.current)next.tabIndex=-1;next.focus({preventScroll:true})}
  })})
 }
 const begin=()=>{
  if(!eligible()||state.current.open)return false
  const host=scope()!;focusBack.current=document.activeElement instanceof HTMLElement&&document.activeElement!==document.body?document.activeElement:null
  const restoreView=handlers.current.capture(),windowPosition={x:scrollX,y:scrollY}
  const scrolling=Array.from(host.querySelectorAll<HTMLElement>('.mobile-panel-body,.canvas-camera,.canvas-viewport')).map(node=>({node,x:node.scrollLeft,y:node.scrollTop}))
  const details=Array.from(host.querySelectorAll<HTMLDetailsElement>('details')).map(node=>({node,open:node.open}))
  restore.current=()=>{
   restoreView();for(const item of details)if(item.node.isConnected)item.node.open=item.open
   requestAnimationFrame(()=>{for(const item of scrolling)if(item.node.isConnected)item.node.scrollTo(item.x,item.y);window.scrollTo(windowPosition.x,windowPosition.y)})
  }
  host.querySelectorAll<HTMLDetailsElement>('.canvas-view-menu').forEach(node=>{node.open=false})
  handlers.current.active(true);setStep(0);setMissing(false);setOpen(true);state.current={open:true,step:0};handlers.current.prepare(0);return true
 }
 // First access waits for an idle Design surface; pointer-down work is never interrupted.
 useEffect(()=>{
  let frame=0
  const inspect=()=>{if(!attempted.current&&!readDesignOnboarding()&&eligible()&&begin())attempted.current=true}
  const schedule=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(inspect)}
  const down=(event:PointerEvent)=>contacts.current.add(event.pointerId),up=(event:PointerEvent)=>{contacts.current.delete(event.pointerId);schedule()}
  const clear=()=>{contacts.current.clear();schedule()}
  window.addEventListener('pointerdown',down,true);window.addEventListener('pointerup',up,true);window.addEventListener('pointercancel',up,true);window.addEventListener('blur',clear)
  const host=scope(),observer=new MutationObserver(schedule);if(host)observer.observe(host,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','data-view','data-object-gesture','data-immersive']})
  const storage=(event:StorageEvent)=>{if(event.key===DESIGN_ONBOARDING_KEY&&readDesignOnboarding())attempted.current=true}
  window.addEventListener('storage',storage);schedule()
  return()=>{cancelAnimationFrame(frame);observer.disconnect();window.removeEventListener('pointerdown',down,true);window.removeEventListener('pointerup',up,true);window.removeEventListener('pointercancel',up,true);window.removeEventListener('blur',clear);window.removeEventListener('storage',storage)}
 // Mutable handlers deliberately read the current editor state without resubscribing.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[])
 useEffect(()=>{if(request!==seenRequest.current){seenRequest.current=request;attempted.current=true;begin()}},[request]) // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{if(open&&(blocked||readOnly||!shown(root.current))){const frame=requestAnimationFrame(()=>finish());return()=>cancelAnimationFrame(frame)}},[blocked,readOnly,open,root]) // eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>()=>{cancelAnimationFrame(restoreFrame.current);restore.current?.();restore.current=null;handlers.current.active(false)},[])
 useLayoutEffect(()=>{
  if(!open)return
  handlers.current.prepare(step);let frame=0,deadline=performance.now()+1200,done=false
  const host=scope()
  const resolve=()=>{
   if(!host)return
   const next=tourTarget(host,step,mobile,template)
   if(shown(next)){
    if(next!==target){next.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});setTarget(next)}
    setRect(spotlightRect(next));setMissing(false);done=true
   }else if(performance.now()>=deadline){setTarget(null);setRect(null);setMissing(true);done=true}
   if(!done)frame=requestAnimationFrame(resolve)
  }
  frame=requestAnimationFrame(resolve)
  const observer=new MutationObserver(()=>{done=false;cancelAnimationFrame(frame);frame=requestAnimationFrame(resolve)})
  if(host)observer.observe(host,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','open','data-panel']})
  return()=>{cancelAnimationFrame(frame);observer.disconnect();deadline=0}
 },[open,step,mobile,template]) // eslint-disable-line react-hooks/exhaustive-deps
 const virtual=useMemo<VirtualElement|null>(()=>target?{contextElement:target,getBoundingClientRect:()=>spotlightRect(target)}:null,[target])
 const {refs,floatingStyles,update}=useFloating({elements:{reference:virtual},strategy:'fixed',placement:mobile?'top':'right',middleware:[offset(12),flip({padding:12,fallbackPlacements:['bottom','top','left','right']}),shift({padding:12}),size({padding:12,apply:({availableHeight,elements})=>{elements.floating.style.maxHeight=`${Math.max(100,availableHeight)}px`}})],whileElementsMounted:autoUpdate})
 const attachFloating=useCallback((node:HTMLDivElement|null)=>refs.setFloating(node),[refs])
 useEffect(()=>{
  if(!open||!target)return
  const adjust=()=>{setRect(spotlightRect(target));void update()}
  const view=window.visualViewport;window.addEventListener('resize',adjust);window.addEventListener('scroll',adjust,true);view?.addEventListener('resize',adjust);view?.addEventListener('scroll',adjust)
  const size=new ResizeObserver(adjust);size.observe(target);adjust()
  return()=>{window.removeEventListener('resize',adjust);window.removeEventListener('scroll',adjust,true);view?.removeEventListener('resize',adjust);view?.removeEventListener('scroll',adjust);size.disconnect()}
 },[open,target,update])
 useEffect(()=>{if(open)title.current?.focus({preventScroll:true})},[open,step])
 const next=()=>{if(step===6)finish('completed');else setStep(value=>value+1)},back=()=>setStep(value=>Math.max(0,value-1))
 const copy=[
  'Text, shapes, images and signatures live here. Add one when it helps the invoice feel like yours.',
  touch?'Tap once to select. Drag the selection to move it; use Move, Resize or Rotate for the other handles. Locked elements stay put.':'Click a block to select it. Drag to move; use the handles to resize or rotate. Locked elements stay put.',
  touch?'Pinch to zoom. Choose Pan to move the page instead of an object. Fit page brings the whole page back.':'Zoom and Fit page live here. Choose Pan to move the view; ordinary wheel scrolling stays scrolling.',
  'Fine-tune size, spacing, color and type here. Properties follow your selection; page settings belong to the design.',
  'Find the sections and elements on the page. Change their order or lock an element before you carry on.',
  template&&!mobile?'The live preview uses sample content. Use the design in an invoice to check its read-only Preview before sending.':'Preview is read-only. Check the pages here, then return to Design when you want to change something.',
  template?'Export a reusable .invtheme file here. To make a PDF, use this design in an invoice and export its committed version.':'Finish the required details and resolve warnings before Export PDF. Export uses the validated, committed design.'
 ][step]
 return <Dialog.Root open={open} onOpenChange={value=>{if(!value)finish('dismissed')}}><Dialog.Portal container={portal}>
  <Dialog.Overlay className="design-tour-overlay" onPointerDown={event=>event.stopPropagation()} onPointerUp={event=>event.stopPropagation()} onClick={event=>{event.stopPropagation();if(event.target===event.currentTarget)finish('dismissed')}}/>
  {rect&&rect.width>0&&rect.height>0&&<div className="design-tour-spotlight" aria-hidden="true" style={{left:rect.x-4,top:rect.y-4,width:rect.width+8,height:rect.height+8}}/>}
  <Dialog.Content ref={attachFloating} className="design-tour-card" style={target?floatingStyles:undefined} data-unanchored={!target} onOpenAutoFocus={event=>{event.preventDefault();title.current?.focus({preventScroll:true})}} onCloseAutoFocus={event=>event.preventDefault()} onPointerDownOutside={event=>event.preventDefault()} onEscapeKeyDown={event=>{event.preventDefault();event.stopPropagation();finish('dismissed')}} onPointerDown={event=>event.stopPropagation()} onPointerUp={event=>event.stopPropagation()} onClick={event=>event.stopPropagation()} onKeyDown={event=>{event.stopPropagation();if(!event.altKey&&!event.ctrlKey&&!event.metaKey){if(event.key==='ArrowRight'){event.preventDefault();next()}else if(event.key==='ArrowLeft'){event.preventDefault();back()}}}}>
   <div className="design-tour-top"><p role="status" aria-live="polite">Step {step+1} of 7</p><button type="button" aria-label="Dismiss Design walkthrough" onClick={()=>finish('dismissed')}><X size={18} aria-hidden="true"/></button></div>
   <div className="design-tour-copy"><Dialog.Title ref={title} tabIndex={-1}>{headings[step]}</Dialog.Title><Dialog.Description>{copy}</Dialog.Description>{missing&&<p className="design-tour-missing" role="status">This control isn’t visible here yet. Continue, or replay from Help when the preview is ready.</p>}<p className="design-tour-note">Just a look around. Your work stays as it is.</p></div>
   <div className="design-tour-footer"><Button variant="ghost" onClick={()=>finish('skipped')}>Skip</Button><div><Button variant="outline" disabled={step===0} onClick={back}>Back</Button><Button onClick={next}>{step===6?'Done':'Next'}</Button></div></div>
  </Dialog.Content>
 </Dialog.Portal></Dialog.Root>
}
