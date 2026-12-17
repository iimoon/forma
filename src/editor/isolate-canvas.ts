export function isolateCanvas(root:HTMLElement,topLayer=true){
  const siblings:{node:HTMLElement;inert:boolean}[]=[]
  let child:Element|null=root
  while(child?.parentElement){for(const node of child.parentElement.children)if(node!==child&&node instanceof HTMLElement){siblings.push({node,inert:node.inert});node.inert=true}if(child.parentElement===document.body)break;child=child.parentElement}
  const previous=document.body.style.overflow;document.body.style.overflow='hidden'
  try{if(topLayer)root.showPopover()}catch{/* Older browsers retain the bounded fixed workspace. */}
  return()=>{try{if(topLayer)root.hidePopover()}catch{/* Already closed. */}document.body.style.overflow=previous;for(const value of siblings)value.node.inert=value.inert}
}
