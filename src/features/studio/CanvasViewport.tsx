import {traceInteraction} from '../../services/interaction-trace'
import {CanvasToolbar} from './CanvasToolbar'
import {useTouchInput,useMobileEditor} from './mobile-editor'
import {cancelCanvasObjects} from './canvas-gesture'
import './editor-workspace.css'
import './canvas-experience.css'
import './mobile-editor.css'
import {ThemeToggle} from '../../app/theme'
import {isolateCanvas} from '../../editor/isolate-canvas'
import { useContext, useEffect, useRef, useState, type RefObject, type ReactNode } from 'react';
import { TransformWrapper, TransformComponent, useControls, useTransformComponent } from 'react-zoom-pan-pinch';
import {ZoomIn,ZoomOut,Scan,Maximize,Minimize,Hand,RotateCcw,Expand,Shrink,ChevronDown} from 'lucide-react';
import { CanvasContext } from './canvas-context';
import { CanvasProfiler } from '../../editor/render-profile';
function ZoomReadout() { return useTransformComponent(({ state }) => <output aria-label="Canvas zoom">{Math.round(state.scale * 100)}%</output>); }
export type CanvasView = {scale:number;x:number;y:number};
function Camera({ children, fit, rememberRef, rememberEnabledRef, viewOptions }: {
    children: ReactNode;
    fit: string;
    rememberRef?:RefObject<CanvasView|null>;
    rememberEnabledRef:RefObject<boolean>;
    viewOptions?:ReactNode;
}) {
    const { zoomIn, zoomOut, zoomToElement, setTransform, instance } = useControls(), root = useRef<HTMLDivElement>(null), [hand, setHand] = useState(false), [space, setSpace] = useState(false);
    const context = useContext(CanvasContext),touch=useTouchInput(),mobile=useMobileEditor();
    const restoreInitial=useRef(true);
    const contacts=useRef(new Set<number>());
    useEffect(()=>{const stop=()=>{contacts.current.clear();if(root.current){root.current.dataset.cameraOwned='true';cancelCanvasObjects(root.current)}};window.addEventListener('blur',stop);return()=>window.removeEventListener('blur',stop)},[]);
    const workspace=()=>root.current?.closest<HTMLElement>('.template-studio,.invoice-editor')??root.current;
    const [full,setFull]=useState(false),[immersive,setImmersive]=useState(false),[modeError,setModeError]=useState('');
    useEffect(()=>{const failed=()=>setModeError('Fullscreen is unavailable in this browser.');window.addEventListener('forma:fullscreen-failed',failed);return()=>window.removeEventListener('forma:fullscreen-failed',failed)},[]);
    useEffect(()=>{const exit=()=>setImmersive(false);window.addEventListener('forma:exit-canvas-view',exit);return()=>window.removeEventListener('forma:exit-canvas-view',exit)},[]);
    useEffect(()=>{const leave=()=>{setImmersive(false);if(document.fullscreenElement===workspace())void document.exitFullscreen().catch(()=>{})};window.addEventListener('popstate',leave);return()=>window.removeEventListener('popstate',leave)},[]);
    const fullButton=useRef<HTMLButtonElement>(null),focusButton=useRef<HTMLButtonElement>(null);
    useEffect(()=>{const change=()=>{setFull(document.fullscreenElement===workspace());requestAnimationFrame(()=>fullButton.current?.focus())};document.addEventListener('fullscreenchange',change);return()=>document.removeEventListener('fullscreenchange',change)},[]);
    const toggleFull=async()=>{try{setModeError('');if(document.fullscreenElement===workspace())await document.exitFullscreen();else {await workspace()?.requestFullscreen();if(immersive)root.current?.showPopover()};requestAnimationFrame(()=>fullButton.current?.focus())}catch{setModeError('Fullscreen is unavailable in this browser. Distraction-free mode is still available.')}};
    useEffect(()=>{if(!immersive&&!full)return;const scope=immersive?root.current:workspace();const restore=scope?isolateCanvas(scope,immersive):()=>{};(full?fullButton:focusButton).current?.focus();const key=(event:KeyboardEvent)=>{if(event.defaultPrevented)return;if(event.key==='Tab'){const nodes=Array.from(scope?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]')??[]).filter(node=>node.getClientRects().length);const first=nodes[0],last=nodes.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}}if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(full)void document.exitFullscreen();else setImmersive(false);requestAnimationFrame(()=>(full?fullButton:focusButton).current?.focus())}};window.addEventListener('keydown',key);return()=>{restore();window.removeEventListener('keydown',key)}},[immersive,full]);
    useEffect(()=>{const blur=()=>setSpace(false);window.addEventListener('blur',blur);return()=>window.removeEventListener('blur',blur)},[]);
    const positionViewMenu=()=>{
      const menu=root.current?.querySelector<HTMLDetailsElement>('.canvas-view-menu'),summary=menu?.querySelector('summary'),body=menu?.querySelector<HTMLElement>('.canvas-view-popover');
      if(!menu?.open||!summary||!body)return;
      const box=summary.getBoundingClientRect(),viewport=window.visualViewport,low=viewport?.offsetTop??0,high=low+(viewport?.height??innerHeight);
      const below=high-box.bottom-16,above=box.top-low-16,useAbove=below<120&&above>below,height=Math.max(44,Math.min(420,useAbove?above:below));
      body.style.top=(useAbove?Math.max(low+8,box.top-height-8):box.bottom+8)+'px';body.style.maxHeight=height+'px';body.style.right=Math.max(8,innerWidth-box.right)+'px';
    };
    const positionMenuRef=useRef(positionViewMenu);
    useEffect(()=>{positionMenuRef.current=positionViewMenu});
    useEffect(()=>{const place=()=>positionMenuRef.current();const frame=requestAnimationFrame(place);window.addEventListener('resize',place);window.visualViewport?.addEventListener('resize',place);window.visualViewport?.addEventListener('scroll',place);return()=>{cancelAnimationFrame(frame);window.removeEventListener('resize',place);window.visualViewport?.removeEventListener('resize',place);window.visualViewport?.removeEventListener('scroll',place)}},[mobile,full,immersive]);
    const resetView=()=>{if(mobile)root.current?.querySelector('.canvas-view-menu')?.removeAttribute('open');root.current?.querySelector('.canvas-camera')?.scrollTo(0,0);void setTransform(0,0,1,0)};
    const fitPage = () => {root.current?.querySelector('.canvas-camera')?.scrollTo(0,0); const node = root.current?.querySelector('.canvas-camera svg'); if (node)
        void zoomToElement(node as unknown as HTMLElement, undefined, 0); };
    const restoreView=()=>{const saved=rememberRef?.current;if(saved){void setTransform(saved.x,saved.y,saved.scale,0);return true}return false};
    const rememberReady=()=>{rememberEnabledRef.current=true};
    const camera = useRef({ resetTransform:resetView, zoomToElement,restoreView,rememberReady });
    useEffect(() => { camera.current = { resetTransform:resetView, zoomToElement,restoreView,rememberReady }; });
    useEffect(() => { let applied = false; const apply = () => { if (applied)
        return; const node = root.current?.querySelector('.canvas-camera svg'); if (!node)
        return; applied = true;const restored=restoreInitial.current&&camera.current.restoreView();restoreInitial.current=false;camera.current.rememberReady();if(restored)return;if (fit === 'fit')
        void camera.current.zoomToElement(node as unknown as HTMLElement, undefined, 0);
    else
        void camera.current.resetTransform(); }; const frame = requestAnimationFrame(apply); const observer = new MutationObserver(apply); if (root.current)
        observer.observe(root.current, { childList: true, subtree: true }); return () => { cancelAnimationFrame(frame); observer.disconnect(); }; }, [fit]);
    useEffect(()=>{const wrapper=root.current?.querySelector<HTMLElement>('.canvas-camera');if(!wrapper)return;
      // The adapter deliberately uses native overflow. The library's public scroll
      // folding handler assumes overflow:hidden and resets scrollTop to zero,
      // making upward native scrolling impossible. Remove it on this owned wrapper.
      wrapper.removeEventListener('scroll',instance.onWrapperScroll);
      const wheel=(event:WheelEvent)=>{if(event.altKey||event.ctrlKey||event.metaKey)return;const state=instance.state;const y=wrapper.scrollTop===0&&event.deltaY<0&&state.positionY<0?Math.min(0,state.positionY-event.deltaY):state.positionY;const x=wrapper.scrollLeft===0&&event.deltaX<0&&state.positionX<0?Math.min(0,state.positionX-event.deltaX):state.positionX;if(x!==state.positionX||y!==state.positionY){event.preventDefault();void setTransform(x,y,state.scale,0)}};wrapper.addEventListener('wheel',wheel,{passive:false});return()=>wrapper.removeEventListener('wheel',wheel)},[instance,setTransform]);
    useEffect(()=>{
      const node=root.current,wrapper=node?.querySelector('.canvas-camera');if(!mobile||!node||!wrapper)return;
      let frame=0;
      const reveal=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
        if(node.dataset.objectGesture==='true'||node.closest('[data-onboarding-active=true]'))return;
        const selected=node.querySelector('[data-selection][aria-pressed=true]');if(!selected)return;
        const box=selected.getBoundingClientRect(),view=wrapper.getBoundingClientRect(),pad=24;
        const shift=(start:number,end:number,low:number,high:number)=>end-start>high-low?(low+high-start-end)/2:start<low?low-start:end>high?high-end:0;
        const dx=shift(box.left,box.right,view.left+pad,view.right-pad),dy=shift(box.top,box.bottom,view.top+pad,view.bottom-pad);
        if(dx||dy)void setTransform(instance.state.positionX+dx,instance.state.positionY+dy,instance.state.scale,0);
      })};
      const size=new ResizeObserver(reveal);size.observe(wrapper);node.addEventListener('forma:reveal-selection',reveal);
      return()=>{size.disconnect();cancelAnimationFrame(frame);node.removeEventListener('forma:reveal-selection',reveal)};
    },[instance,setTransform,mobile]);
    return <div ref={root} onGotPointerCaptureCapture={event=>traceInteraction('capture',{pointerId:event.pointerId})} onLostPointerCaptureCapture={event=>traceInteraction('capture-lost',{pointerId:event.pointerId})} onWheelCapture={event=>{if(event.altKey||event.ctrlKey||event.metaKey)cancelCanvasObjects(event.currentTarget)}} onPointerDownCapture={event=>{
      traceInteraction('contact',{pointerId:event.pointerId,input:event.pointerType,buttons:event.buttons,pan:hand||space});
      if(event.button===1||(event.target instanceof Element&&event.target.closest('.canvas-camera-toolbar')))cancelCanvasObjects(event.currentTarget);
      if(event.pointerType!=='touch')return;
      if(contacts.current.size===0)event.currentTarget.dataset.cameraOwned='false';
      contacts.current.add(event.pointerId);
      if(contacts.current.size>1){traceInteraction('camera-takeover',{contacts:contacts.current.size});event.currentTarget.dataset.cameraOwned='true';cancelCanvasObjects(event.currentTarget)}
    }} onPointerUpCapture={event=>{contacts.current.delete(event.pointerId);const node=event.currentTarget;if(!contacts.current.size)queueMicrotask(()=>{node.dataset.cameraOwned='false'})}} onPointerCancelCapture={event=>{contacts.current.delete(event.pointerId);const node=event.currentTarget;cancelCanvasObjects(node);if(event.pointerType==='touch')node.dataset.cameraOwned='true';if(!contacts.current.size)queueMicrotask(()=>{node.dataset.cameraOwned='false'})}} popover="manual" className="canvas-viewport" data-immersive={immersive} data-pan={hand || space} tabIndex={0} role="region" aria-label="Document canvas viewport" onKeyDown={event => {
            if (event.defaultPrevented || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement)
                return;
            if(event.key==='Escape'){setHand(false);setSpace(false)}
        if (event.code === 'Space' && !(event.target instanceof Element && event.target.closest('button,summary,[role=button]'))) {
                setSpace(true);
                event.preventDefault();
            }
            if (event.target === event.currentTarget && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
                event.preventDefault();
                const state = instance.state;
                void setTransform(state.positionX + (event.key === 'ArrowLeft' ? 40 : event.key === 'ArrowRight' ? -40 : 0), state.positionY + (event.key === 'ArrowUp' ? 40 : event.key === 'ArrowDown' ? -40 : 0), state.scale, 0);
            }
            if (event.target === event.currentTarget && (event.key === '+' || event.key === '=')) {
                event.preventDefault();
                void zoomIn(.2, 0);
            }
            if (event.target === event.currentTarget && event.key === '-') {
                event.preventDefault();
                void zoomOut(.2, 0);
            }
            if (event.target === event.currentTarget && event.key === '0') {
                event.preventDefault();
                void setTransform(0,0,1,0);
            }
        }} onKeyUp={event => { if (event.code === 'Space')
        setSpace(false); }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget))
        setSpace(false); }}>
    <div className="canvas-camera-toolbar" role="toolbar" aria-label="Document view">
      <div className="canvas-zoom-controls" role="group" aria-label="Zoom controls"><button aria-label="Zoom out" title="Zoom out" onClick={()=>void zoomOut(.2,0)}><ZoomOut size={16} aria-hidden="true"/></button><ZoomReadout/>
      <button aria-label="Zoom in" title="Zoom in" onClick={()=>void zoomIn(.2,0)}><ZoomIn size={16} aria-hidden="true"/></button></div>
      <button onClick={fitPage} title="Fit page" aria-label="Fit page"><Scan size={16} aria-hidden="true"/><span className="canvas-fit-label">Fit page</span></button>
      <button aria-label="Pan" aria-pressed={hand} onClick={()=>setHand(value=>!value)} title={touch?'Pan the canvas':'Pan (Space + drag)'}><Hand size={16} aria-hidden="true"/><span className="canvas-pan-label">Pan</span></button>
      <details className="canvas-view-menu" open={false} onToggle={positionViewMenu} onKeyDown={event=>{if(event.key==='Escape'&&event.currentTarget.open){event.preventDefault();event.stopPropagation();event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus()}}}><summary>View<ChevronDown className="canvas-view-caret" size={12} aria-hidden="true"/></summary><div className="canvas-view-popover"><button className="canvas-view-close" onClick={()=>{const menu=root.current?.querySelector<HTMLDetailsElement>('.canvas-view-menu');if(menu){menu.open=false;menu.querySelector('summary')?.focus()}}}>Close view controls</button>
        {mobile&&<CanvasToolbar/>}<span className="canvas-theme-control"><ThemeToggle/><span className="canvas-theme-label">Appearance</span></span>
        {context?.startTour&&<button data-design-help disabled={immersive} title={immersive?"Leave distraction-free to replay the Design walkthrough":undefined} onClick={event=>{event.currentTarget.focus({preventScroll:true});context?.startTour?.()}}>Design walkthrough</button>}<button onClick={resetView} title="Fit width"><Expand size={16} aria-hidden="true"/>Fit width</button>
        <button onClick={resetView} title="Reset view"><RotateCcw size={16} aria-hidden="true"/>Reset view</button>
        <button className="canvas-fullscreen-control" ref={fullButton} onClick={()=>void toggleFull()} aria-pressed={full}>{full?<Minimize size={16} aria-hidden="true"/>:<Maximize size={16} aria-hidden="true"/>}{full?'Exit fullscreen':'Fullscreen'}</button>
        <button ref={focusButton} aria-pressed={immersive} onClick={()=>setImmersive(value=>!value)}>{immersive?<Shrink size={16} aria-hidden="true"/>:<Expand size={16} aria-hidden="true"/>}{immersive?'Exit distraction-free':'Distraction-free'}</button>
        {viewOptions}<span className="canvas-view-hint">{touch?'Pinch to zoom. Drag empty canvas to pan.':'Space + drag / Alt + wheel / pinch'}</span>
      </div></details>
    </div>
    <TransformComponent wrapperProps={{tabIndex:0,role:"region","aria-label":"Scrollable document pages"}} wrapperClass="canvas-camera" contentClass="canvas-camera-content" wrapperStyle={{ width: '100%', height: 'min(75dvh,900px)', minHeight: '320px', overflow: 'auto' }} contentStyle={{ width: '100%', display: 'block' }}><CanvasProfiler>{children}</CanvasProfiler></TransformComponent>
    {modeError&&<p role="status">{modeError}</p>}
    {context?.tool === 'text' && <p className="studio-hint" role="status">{touch?'Tap the page to place text.':'Click the page to place text. Escape returns to Select.'}</p>}
    <span className="sr-only" data-camera-hand={hand || space}/>
  </div>;
}
export function CanvasViewport({ children, fit = 'width', rememberRef, viewOptions }: {
    children: ReactNode;
    fit?: string;
    viewOptions?:ReactNode;
    rememberRef?:RefObject<CanvasView|null>;
}) {
    const middle = useRef(false), root = useRef<HTMLDivElement>(null),rememberEnabledRef=useRef(false);
    return <div ref={root} onMouseDownCapture={event => { middle.current = event.button === 1; }} onMouseUpCapture={() => { middle.current = false; }}><TransformWrapper initialScale={1} onTransform={(_,state)=>{traceInteraction('camera',{scale:state.scale,x:state.positionX,y:state.positionY});if(rememberRef&&rememberEnabledRef.current)rememberRef.current={scale:state.scale,x:state.positionX,y:state.positionY}}} minScale={.2} maxScale={4} limitToBounds={false} smooth={false} trackPadPanning={{disabled:true}} zoomAnimation={{ disabled: true }} wheel={{ activationKeys: ['Alt'], step: .12 }} panning={{ excluded:['canvas-element-hit','canvas-resize','canvas-section-hit','moveable-control','moveable-area'], activationKeys: keys => middle.current || keys.includes(' ') || !!root.current?.querySelector('[data-camera-hand=true]'), allowMiddleClickPan: true, allowRightClickPan: false, velocityDisabled: true }} doubleClick={{ disabled: true }}><Camera fit={fit} rememberRef={rememberRef} rememberEnabledRef={rememberEnabledRef} viewOptions={viewOptions}>{children}</Camera></TransformWrapper></div>;
}
