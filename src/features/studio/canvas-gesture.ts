import {traceInteraction} from '../../services/interaction-trace'
import { useEffect, useRef } from 'react'

export const CANCEL_CANVAS_GESTURE = 'forma:cancel-canvas-object-gesture'

export function cameraOwnsGesture(node: Element | null): boolean {
  return !!node?.closest('[data-camera-owned="true"],.canvas-viewport[data-pan="true"]')
}

// Discard object projections synchronously before the camera handles contact two.
export function cancelCanvasObjects(viewport: Element) {
  viewport.dispatchEvent(new Event(CANCEL_CANVAS_GESTURE))
}

export function useCanvasGestureCancel(root: () => Element | null, cancel: () => void) {
  const latest = useRef(cancel)
  useEffect(() => { latest.current = cancel })
  useEffect(() => {
    const viewport = root()?.closest('.canvas-viewport')
    const stop = (event:Event) => {traceInteraction('cancel-request',{reason:event.type});latest.current()}
    viewport?.addEventListener(CANCEL_CANVAS_GESTURE, stop)
    window.addEventListener('resize', stop)
    document.addEventListener('fullscreenchange',stop)
    return () => {
      viewport?.removeEventListener(CANCEL_CANVAS_GESTURE, stop)
      window.removeEventListener('resize', stop)
      document.removeEventListener('fullscreenchange',stop)
    }
  }, [root])
}
