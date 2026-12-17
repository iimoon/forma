import {Bold,Italic} from 'lucide-react'
import type {DesignSnapshotV2} from '../../domain/template/model'
type Face=DesignSnapshotV2['typography']['fontId']
export function FontStyleControls({fontId,onChange}:{fontId:Face;onChange:(id:Face)=>void}){
  const bold=fontId.includes('bold')||fontId.includes('semibold'),italic=fontId.includes('italic')
  const choose=(b:boolean,i:boolean)=>onChange(`${fontId.startsWith('lora')?'lora':'noto-sans'}-latin-${b?i?'bold-italic':'bold':i?'italic':'regular'}` as Face)
  return <div className="font-style-controls" role="group" aria-label="Font style"><button aria-label="Bold" title="Bold — genuine bundled face" aria-pressed={bold} onClick={()=>choose(!bold,italic)}><Bold size={16} aria-hidden="true"/></button><button aria-label="Italic" title="Italic — genuine bundled face" aria-pressed={italic} onClick={()=>choose(bold,!italic)}><Italic size={16} aria-hidden="true"/></button></div>
}
