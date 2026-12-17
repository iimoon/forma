import {LoadingState} from '../../components/LoadingState'
import {ToolBoundary} from '../../components/ToolBoundary'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { CatalogStarterId } from '../../domain/template/starter-catalog'

export type PreviewSource = { starter: CatalogStarterId } | { template: string; revision: number }
const PreviewContent = lazy(() => import('./TemplatePreviewContent'))

export function TemplatePreview({ source }: { source: PreviewSource }) {
  const target = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const element = target.current
    if (!element) return
    const observer = new IntersectionObserver(([entry]) => setVisible(!!entry?.isIntersecting), { rootMargin: '80px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const key = 'starter' in source ? source.starter : `${source.template}:${source.revision}`
  const [ready,setReady]=useState('')
  const onReady=useCallback(()=>setReady(key),[key])
  return <div className="template-preview" ref={target}>
    {visible&&ready!==key&&<div className="template-preview-placeholder"><LoadingState key={key} kind="preview" label="Preparing sample preview…" announce={false}/></div>}{visible && <ToolBoundary key={key} label="Sample preview" onError={onReady} fallback={<span className="template-preview-message">Open Studio to preview</span>}><Suspense fallback={null}><PreviewContent key={key} source={source} onReady={onReady}/></Suspense></ToolBoundary>}
  </div>
}
