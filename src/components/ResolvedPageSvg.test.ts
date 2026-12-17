import {expect,it} from 'vitest'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {ResolvedPageSvg} from './ResolvedPageSvg'
import type {ResolvedPage} from '../document/model'
it.each(['background','foreground'] as const)('interactive %s projection retains layer order and cannot hide protected flow text with the same source ID',layer=>{
  const page:ResolvedPage={index:0,width:210,height:297,sections:[],primitives:[
    {kind:'text',id:'invoice-identity',sourceId:'header',text:'Invoice FINANCIAL',x:10,y:20,width:30,height:5,baseline:24,fontSize:10,color:'#252525',protected:true},
    {kind:'shape',id:'header@0',sourceId:'header',x:30,y:30,width:20,height:20,color:'#ff0000',decoration:true,layer:'foreground'},
  ]}
  page.primitives[1]!.layer=layer
  if(layer==='background')page.primitives.reverse()
  const before=structuredClone(page)
  const interactive=renderToStaticMarkup(createElement(ResolvedPageSvg,{page,transientDecoration:{sourceId:'header',content:createElement('rect',{fill:'#00ff00',width:20,height:20})}}))
  expect(interactive).toContain('Invoice FINANCIAL');expect(interactive).not.toContain('#ff0000')
  expect(interactive.includes('#00ff00')).toBe(true)
  expect(interactive.indexOf('#00ff00')<interactive.indexOf('Invoice FINANCIAL')).toBe(layer==='background')
  const normal=renderToStaticMarkup(createElement(ResolvedPageSvg,{page}))
  expect(normal).toContain('Invoice FINANCIAL');expect(normal).toContain('#ff0000')
  expect(page).toEqual(before)
})
