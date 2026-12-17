import { expect,it } from 'vitest'
import { snapBox, transformDecoration } from './design-geometry'
import { createElement, elementNames } from '../domain/template/elements'
import { starterDesign } from '../domain/template/snapshots'
import { designSnapshotV2Schema } from '../domain/template/model'
import { DesignHistory } from './design-history'
it('validates every bounded element preset without shared mutable snapshots',()=>{
  const design=starterDesign('forma-classic','source')
  for(const preset of Object.keys(elementNames) as (keyof typeof elementNames)[]) {
    const element=createElement(preset,preset,design)
    expect(designSnapshotV2Schema.safeParse({...design,decorations:[element]}).success).toBe(true)
    if(element.kind==='text')element.typography.color='#111111'
    expect(design.typography.color).not.toBe('#111111')
  }
})
it('snaps edges and centers deterministically while resize keeps its origin',()=>{
  const target={x:18,y:18,width:174,height:261},box={x:19,y:20,width:40,height:20}
  expect(snapBox(box,[target],3).box).toEqual({...box,x:18,y:18})
  expect(snapBox({...box,width:172},[target],3,true).box.x).toBe(19)
  expect(box.x).toBe(19)
})
it('preserves dynamic sizing and commits a transform as one reversible command',()=>{
  const design=starterDesign('forma-classic','source'),element=createElement('background','background',design),origin={x:0,y:0,width:210,height:297}
  const next=transformDecoration({...element,locked:false},origin,{x:2,y:3,width:200,height:280})
  expect(next.width).toEqual({mode:'reference',ratio:200/210,insetMm:0})
  design.decorations=[{...element,locked:false}]
  const history=new DesignHistory(),after=history.apply(design,{kind:'transform-decoration',expected:design.decorations[0]!,decoration:next},'Resize')
  expect(after.decorations[0]).toEqual(next);expect(history.undo()).toEqual(design);expect(history.canUndo).toBe(false)
  expect(()=>history.apply(after,{kind:'transform-decoration',expected:design.decorations[0]!,decoration:next},'Stale')).toThrow()
  expect(()=>history.apply({...design,decorations:[element]},{kind:'transform-decoration',expected:element,decoration:next},'Locked')).toThrow()
})
