import {useEffect,useState} from 'react'

type Kind='startup'|'list'|'invoice'|'design'|'resources'|'preview'|'notice'
export function LoadingState({label,kind='list',announce=true,longLabel='This is taking longer. Keep this tab open; your saved work is still on this device.'}:{label:string;kind?:Kind;announce?:boolean;longLabel?:string}) {
  // Startup spans HTML and router hydration; do not restart its visibility clock.
  const [phase,setPhase]=useState(()=>kind==='startup'?(performance.now()>=8000?2:performance.now()>=180?1:0):0)
  useEffect(()=>{
    const elapsed=kind==='startup'?performance.now():0
    const show=window.setTimeout(()=>setPhase(current=>Math.max(current,1)),Math.max(0,180-elapsed))
    const longer=window.setTimeout(()=>setPhase(2),Math.max(0,8000-elapsed))
    return()=>{clearTimeout(show);clearTimeout(longer)}
  },[kind])
  return <section className="loading-state" data-loading={kind} data-visible={phase>0} data-long={phase===2} aria-busy="true" aria-hidden={announce?undefined:true}>
    {kind==='startup'&&<h1 className="sr-only">Opening Forma</h1>}
    {(kind==='startup'||kind==='notice')&&<span className="loading-paper-mark" aria-hidden="true"/>}
    {kind==='startup'&&<span className="startup-brand" aria-hidden="true">forma<span>.</span></span>}
    <p className="loading-status" role={announce?'status':undefined} aria-live={announce?'polite':undefined} aria-atomic="true">{phase>0?(phase===2?longLabel:label):''}</p>
    {kind!=='startup'&&kind!=='notice'&&<div className="loading-visual" aria-hidden="true">{['controls','paper','details'].map(part=><div className={`loading-piece loading-${part}`} key={part}>{[0,1,2,3].map(line=><i key={line}/>)}</div>)}</div>}
    {kind==='startup'&&<a className="startup-recovery" href="">Reload Forma</a>}
  </section>
}
