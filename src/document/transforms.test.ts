import {expect,it} from 'vitest'
import {rotatedBounds} from './transforms'
it('preserves unrotated geometry exactly and computes conservative quarter-turn bounds',()=>{
  const box={x:10,y:20,width:40,height:10}
  expect(rotatedBounds(box)).toBe(box)
  const rotated=rotatedBounds(box,{degrees:90,cx:30,cy:25})
  expect(rotated.x).toBeCloseTo(25);expect(rotated.y).toBeCloseTo(5)
  expect(rotated.width).toBeCloseTo(10);expect(rotated.height).toBeCloseTo(40)
})
it('uses the common element pivot even for separate text-line fragments',()=>{
  const rotation={degrees:45,cx:50,cy:50},first=rotatedBounds({x:30,y:30,width:10,height:5},rotation),second=rotatedBounds({x:30,y:40,width:10,height:5},rotation)
  expect(second.x-first.x).toBeCloseTo(-10/Math.sqrt(2))
  expect(second.y-first.y).toBeCloseTo(10/Math.sqrt(2))
})
