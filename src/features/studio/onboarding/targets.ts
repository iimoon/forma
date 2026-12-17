export function shown(node:Element|null):node is HTMLElement{
 return node instanceof HTMLElement&&node.isConnected&&node.getClientRects().length>0&&getComputedStyle(node).visibility!=='hidden'
}
function button(scope:HTMLElement,selector:string,text:string){return Array.from(scope.querySelectorAll<HTMLElement>(selector)).find(node=>shown(node)&&node.textContent?.trim()===text)??null}
export function tourTarget(scope:HTMLElement,step:number,mobile:boolean,template:boolean):HTMLElement|null{
 const first=(selectors:string)=>{for(const selector of selectors.split(',')){const node=Array.from(scope.querySelectorAll<HTMLElement>(selector)).find(shown);if(node)return node}return null}
 switch(step){
  case 0:return mobile?button(scope,'.mobile-design-tools button','Add'):first('.element-library')
  case 1:return first('.canvas-camera,.invoice-preview-empty,.studio-preview-placeholder,.studio-canvas')
  case 2:return first('.canvas-camera-toolbar')
  case 3:return mobile?first('.mobile-panel-slot[data-open=true] .mobile-panel-heading'):first('.studio-properties')
  case 4:return first('.studio-layers .layer-disclosure>summary')
  case 5:return button(scope,'.invoice-view-switch button,.studio-view-switch button','Preview')??(template?first('.studio-canvas-toolbar'):null)
  case 6:return template?button(scope,'.studio-footer button,.mobile-template-actions button','Export template'):first('.invoice-export-button')
  default:return null
 }
}
// Reference only the visible, compact portion. A whole canvas/panel would leave
// no room for a reachable card on a phone; controls retain their complete box.
export function spotlightRect(target:HTMLElement){
 const view=window.visualViewport,left=view?.offsetLeft??0,top=view?.offsetTop??0,right=left+(view?.width??innerWidth),bottom=top+(view?.height??innerHeight)
 const box=target.getBoundingClientRect();let x=Math.max(left+8,box.left),y=Math.max(top+8,box.top),r=Math.min(right-8,box.right),b=Math.min(bottom-8,box.bottom)
 for(let parent=target.parentElement;parent&&parent!==document.body;parent=parent.parentElement){
  const css=getComputedStyle(parent),clip=parent.getBoundingClientRect()
  if(css.display==='contents')continue
  if(/auto|scroll|hidden|clip/.test(css.overflowX)){x=Math.max(x,clip.left);r=Math.min(r,clip.right)}
  if(/auto|scroll|hidden|clip/.test(css.overflowY)){y=Math.max(y,clip.top);b=Math.min(b,clip.bottom)}
 }
 return new DOMRect(x,y,Math.max(0,r-x),Math.max(0,Math.min(96,b-y)))
}
