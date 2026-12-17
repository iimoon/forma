// Admission bounds before browser decoding allocates a pixel surface. Decoding
// still follows: these headers alone never establish a valid image.
export function rasterDimensions(bytes:Uint8Array,mime:string) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  let width=0,height=0
  if(mime==='image/png'){
    if(bytes.length<33||view.getUint32(0)!==0x89504e47||view.getUint32(4)!==0x0d0a1a0a||view.getUint32(8)!==13||view.getUint32(12)!==0x49484452)throw new Error('Invalid PNG header.')
    width=view.getUint32(16);height=view.getUint32(20)
  }else if(mime==='image/jpeg'){
    if(bytes[0]!==255||bytes[1]!==216)throw new Error('Invalid JPEG header.')
    let offset=2
    while(offset+3<bytes.length){
      if(bytes[offset++]!==255)throw new Error('Invalid JPEG segment.')
      while(bytes[offset]===255)offset++
      const marker=bytes[offset++]!
      if(marker===0xda||marker===0xd9)break
      if(marker===0x01||marker>=0xd0&&marker<=0xd8)continue
      if(offset+2>bytes.length)throw new Error('Truncated JPEG segment.')
      const length=view.getUint16(offset)
      if(length<2||offset+length>bytes.length)throw new Error('Truncated JPEG segment.')
      if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){
        if(length<8)throw new Error('Invalid JPEG frame.')
        const h=view.getUint16(offset+3),w=view.getUint16(offset+5)
        if(width&&(width!==w||height!==h))throw new Error('Conflicting JPEG frames.')
        width=w;height=h
      }
      offset+=length
    }
  }else throw new Error('Only PNG/JPEG images are supported.')
  if(width<1||height<1||width>4096||height>4096||width*height>8000000)throw new Error('Use an image at most 4096 px per side and 8 megapixels.')
  return {width,height}
}
