import { useEffect, useState, useSyncExternalStore } from 'react'

const query = '(max-width: 1239px)'
const subscribe = (notify: () => void) => {
  const media = matchMedia(query)
  media.addEventListener('change', notify)
  return () => media.removeEventListener('change', notify)
}
export const useMobileEditor = () => useSyncExternalStore(subscribe, () => matchMedia(query).matches, () => false)

// Actual input takes precedence over the primary-pointer media query on hybrids.
export function useTouchInput() {
  const [touch, setTouch] = useState(() => matchMedia('(pointer: coarse)').matches)
  useEffect(() => {
    const update = (event: PointerEvent) => setTouch(event.pointerType === 'touch' || event.pointerType === 'pen')
    window.addEventListener('pointerdown', update, true)
    return () => window.removeEventListener('pointerdown', update, true)
  }, [])
  return touch
}

export function useVisualWorkspace() {
  useEffect(() => {
    const viewport = window.visualViewport
    const header=document.querySelector<HTMLElement>('.shell-header')
    const update = () => {
      document.documentElement.style.setProperty('--editor-visible-height', `${viewport?.height ?? innerHeight}px`)
      document.documentElement.style.setProperty('--editor-header-height', (document.fullscreenElement?0:Math.max(0,header?.getBoundingClientRect().bottom??72))+'px')
      document.documentElement.style.setProperty('--editor-visible-top', `${viewport?.offsetTop ?? 0}px`)
    }
    update()
    const headerSize=new ResizeObserver(update);if(header)headerSize.observe(header)
    window.addEventListener('scroll',update,{passive:true})
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    document.addEventListener('fullscreenchange',update)
    return () => {
      headerSize.disconnect()
      window.removeEventListener('scroll',update)
      viewport?.removeEventListener('resize', update)
      viewport?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      document.removeEventListener('fullscreenchange',update)
    }
  }, [])
}

export function useCanvasUnit(root: () => Element | null, active = true) {
  const [unit,setUnit]=useState(1)
  useEffect(()=>{
    if(!active)return
    const node=root(),svg=node?.querySelector('svg')??node?.closest('svg')
    if(!svg)return
    const update=()=>{const width=svg.getBoundingClientRect().width;if(width>0)setUnit(width/210)}
    const size=new ResizeObserver(update);size.observe(svg)
    const camera=svg.closest('.canvas-camera-content')
    const transform=new MutationObserver(update);if(camera)transform.observe(camera,{attributes:true,attributeFilter:['style']})
    update()
    return()=>{size.disconnect();transform.disconnect()}
  },[root,active])
  return unit
}
