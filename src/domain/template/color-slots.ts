import type { DesignSnapshotV2 } from './model'
// Explicit, non-executable style addresses. No arbitrary property paths/imports.
type ColorDesign = {
  page:{background:string}; typography:{color:string}; table:{headerFill:string;ruleColor:string};
  sections:{id:string;typography:{color:string}}[];
  decorations:{id:string;kind:string;fill?:string;color?:string;stroke?:{color:string};typography?:{color:string}}[];
}
export function colorSlots(design:ColorDesign) {
  const slots=new Map<string,{value:string;set:(color:string)=>void;transparent:boolean}>()
  const add=(key:string,value:string,set:(color:string)=>void,transparent=false)=>slots.set(key,{value,set,transparent})
  add('page.background',design.page.background,color=>{design.page.background=color})
  add('typography.color',design.typography.color,color=>{design.typography.color=color})
  add('table.headerFill',design.table.headerFill,color=>{design.table.headerFill=color})
  add('table.ruleColor',design.table.ruleColor,color=>{design.table.ruleColor=color})
  for(const section of design.sections)add(`section:${section.id}:text`,section.typography.color,color=>{section.typography.color=color})
  for(const element of design.decorations){
    if(element.fill!==undefined)add(`decoration:${element.id}:fill`,element.fill,color=>{element.fill=color},true)
    if(element.stroke)add(`decoration:${element.id}:stroke`,element.stroke.color,color=>{element.stroke!.color=color})
    if(element.color!==undefined)add(`decoration:${element.id}:color`,element.color,color=>{element.color=color})
    if(element.typography)add(`decoration:${element.id}:text`,element.typography.color,color=>{element.typography!.color=color})
  }
  return slots
}
// Preview scheduling only. Literal fallbacks are schema-checked, so changing a
// name/link without changing paint does not require another document resolution.
// Committed export still validates and resolves the complete immutable snapshot.
export function withoutColorMetadata(design:DesignSnapshotV2):DesignSnapshotV2 {
  const {palette,colorLinks,...paint}=design
  void palette;void colorLinks
  return paint
}
