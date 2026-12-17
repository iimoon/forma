import {expect,it} from 'vitest'
import {createCanvas} from '@napi-rs/canvas'
import {rasterDimensions} from './raster-header'
it('admits bounded PNG and JPEG headers before full decoding',()=>{
  const canvas=createCanvas(80,40)
  expect(rasterDimensions(canvas.toBuffer('image/png'),'image/png')).toEqual({width:80,height:40})
  expect(rasterDimensions(canvas.toBuffer('image/jpeg'),'image/jpeg')).toEqual({width:80,height:40})
})
it('rejects oversized, truncated and disguised image headers before allocation',()=>{
  const canvas=createCanvas(80,40),png=canvas.toBuffer('image/png')
  new DataView(png.buffer,png.byteOffset,png.byteLength).setUint32(16,100000)
  expect(()=>rasterDimensions(png,'image/png')).toThrow(/4096/)
  expect(()=>rasterDimensions(new Uint8Array([255,216,255,224,0,99]),'image/jpeg')).toThrow()
  expect(()=>rasterDimensions(new TextEncoder().encode('<svg/>'),'image/png')).toThrow()
})
it('rejects MIME disagreement and excessive decoded pixels',()=>{
  const canvas=createCanvas(80,40)
  expect(()=>rasterDimensions(canvas.toBuffer('image/jpeg'),'image/png')).toThrow()
  expect(()=>rasterDimensions(canvas.toBuffer('image/png'),'image/jpeg')).toThrow()
  const png=canvas.toBuffer('image/png'),view=new DataView(png.buffer,png.byteOffset,png.byteLength)
  view.setUint32(16,4096);view.setUint32(20,4096)
  expect(()=>rasterDimensions(png,'image/png')).toThrow()
})
