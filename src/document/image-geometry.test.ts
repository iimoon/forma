import {expect,it} from 'vitest'
import {imagePlacement,imageClip} from './image-geometry'
import {resizeBox,RESIZE_HANDLES} from '../editor/resize-geometry'
import {designSnapshotV2Schema} from '../domain/template/model'
import {starterDesign} from '../domain/template/snapshots'
import {DesignHistory} from '../editor/design-history'
it('fits and crops from one shared normalized source rectangle',()=>{
  const box={x:10,y:20,width:40,height:40}
  expect(imagePlacement(box,200,100,'contain')).toEqual({x:10,y:30,width:40,height:20})
  expect(imagePlacement(box,200,100,'cover')).toEqual({x:-10,y:20,width:80,height:40})
  expect(imagePlacement(box,200,100,'contain',{x:0.5,y:0,width:0.5,height:1})).toEqual({x:-30,y:20,width:80,height:40})
  const crop={x:0.5,y:0,width:0.5,height:0.5}
  expect(imageClip(box,200,100,'contain',crop)).toEqual({x:10,y:30,width:40,height:20})
  expect(imageClip(box,200,100,'cover',crop)).toEqual(box)
})
it('resizes eight handles with a fixed opposite anchor, including rotated aspect-locked geometry',()=>{
  const box={x:10,y:20,width:40,height:20}
  for(const handle of RESIZE_HANDLES){const result=resizeBox(box,2,3,handle);expect(result.width).toBe(40+handle.x*2);expect(result.height).toBe(20+handle.y*3)}
  const left=resizeBox(box,-10,0,RESIZE_HANDLES[3]!)
  expect(left.x+left.width).toBe(50)
  const rotated=resizeBox(box,0,10,RESIZE_HANDLES[7]!,90,true)
  expect(rotated.width/rotated.height).toBe(2)
  expect(rotated.x+rotated.width/2+rotated.height/2).toBeCloseTo(40)
  expect(rotated.y+rotated.height/2-rotated.width/2).toBeCloseTo(10)
})
it('requires owned image references, rejects invalid crops and accepts independently registered font identities',()=>{
  const design=starterDesign('editorial','images'),base=design.decorations[0]!
  const image={...base,kind:'image',resourceId:'a'.repeat(64),fit:'contain'}
  // Strip properties specific to the old rectangle rather than silently accepting them.
  const {fill,...decoration}=image as typeof image & {fill?:string};void fill
  expect(designSnapshotV2Schema.safeParse({...design,decorations:[decoration]}).success).toBe(false)
  const resource={id:'a'.repeat(64),name:'Logo',purpose:'logo',mime:'image/png',width:100,height:100}
  expect(designSnapshotV2Schema.safeParse({...design,resources:[resource],decorations:[decoration]}).success).toBe(true)
  expect(designSnapshotV2Schema.safeParse({...design,resources:[resource],decorations:[{...decoration,crop:{x:0.8,y:0,width:0.5,height:1}}]}).success).toBe(false)
  expect(designSnapshotV2Schema.safeParse({...design,typography:{...design.typography,fontId:'noto-sans-latin-semibold'}}).success).toBe(true)
})
it('removes unused snapshot references in the same undoable image deletion without deleting immutable bytes',()=>{
  const resource={id:'a'.repeat(64),name:'Logo',purpose:'logo',mime:'image/png',width:100,height:50}
  const image={kind:'image',id:'brand-image',name:'Logo',resourceId:resource.id,fit:'contain',visible:true,locked:false,xMm:0,yMm:180,width:{mode:'fixed',mm:40},height:{mode:'fixed',mm:20},anchor:{kind:'page',scope:'first',referenceBox:'printable'},layer:'foreground',zIndex:0}
  const design=designSnapshotV2Schema.parse({...starterDesign('editorial','reference-cleanup'),resources:[resource],decorations:[image]}),history=new DesignHistory()
  const next=history.apply(design,{kind:'remove-decoration',id:'brand-image'},'Remove image')
  expect(next.resources).toEqual([]);expect(history.undo()).toEqual(design)
})
