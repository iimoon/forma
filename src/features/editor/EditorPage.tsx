import fontUrl from '@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url'
import { createTextMeasurer } from '../../document/text'
import { App } from '../../app/App'
import '../../app/harness.css'

// The route module (including fontkit) and font fetch are isolated from the
// landing/workspace graph. The pure renderer and fixtures are unchanged.
const response = await fetch(fontUrl)
if (!response.ok) throw new Error(`Font fetch failed: ${response.status}`)
const fontBytes = new Uint8Array(await response.arrayBuffer())
const measurer = createTextMeasurer(fontBytes)

export function Component() {
  return <App fontBytes={fontBytes} measurer={measurer}/>
}
