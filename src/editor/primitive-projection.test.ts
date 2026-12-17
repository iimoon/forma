import {expect,it} from 'vitest'
import {primitiveProjection} from './primitive-projection'
it('resizes vector paint while text only moves and rotates without stretching glyphs',()=>{
  const before={x:20,y:30,width:40,height:20},after={x:25,y:40,width:80,height:50}
  expect(primitiveProjection(before,after,45)).toContain('scale(2 2.5)')
  const text=primitiveProjection(before,after,45,true)
  expect(text).not.toContain('scale(');expect(text).toContain('translate(5 10)');expect(text).toContain('rotate(45)')
})
