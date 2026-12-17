import {useEffect,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowUpRight,Check,FileText,Pause,Play,RotateCcw} from 'lucide-react'
import atelier from './assets/atelier.svg?raw'
import editorial from './assets/editorial.svg?raw'
import retainer from './assets/retainer.svg?raw'
const papers={atelier,editorial,retainer}
// Repository-owned renderer captures only. Never accepts imported/user markup.
// The five seller text runs belong to the actual Atelier Freeform seller frame.
const movingPaper=atelier.replace(/(<text\b[^>]*>[^<]*<\/text>)/g,text=>{
 const y=Number(text.match(/\by="([^"]+)"/)?.[1]);return y>43&&y<68?`<g class="paper-seller">${text}</g>`:text
})
export function Paper({kind='atelier',selected=false,moved=false,styled=false}:{kind?:keyof typeof papers;selected?:boolean;moved?:boolean;styled?:boolean}){
 const host=useRef<HTMLDivElement>(null),[ready,setReady]=useState(()=>typeof IntersectionObserver==='undefined')
 useEffect(()=>{
  if(typeof IntersectionObserver==='undefined')return
  const observer=new IntersectionObserver(entries=>{if(entries.some(entry=>entry.isIntersecting)){setReady(true);observer.disconnect()}},{rootMargin:'300px'})
  if(host.current)observer.observe(host.current)
  return()=>observer.disconnect()
 },[])
 return <div ref={host} className="landing-paper" data-selected={selected} data-moved={moved} data-styled={styled} aria-hidden="true"><div className="landing-paper-svg" dangerouslySetInnerHTML={ready?{__html:kind==='atelier'?movingPaper:papers[kind]}:undefined}/>{selected&&<><span className="paper-selection"><i/><i/><i/><i/></span>{moved&&<span className="paper-guide"/>}</>}</div>
}
const stages=[
 {title:'A good place to start.',detail:'A few details. A clean page.'},
 {title:'Nothing’s stuck.',detail:'Find your line. Settle right in.'},
 {title:'A little more you.',detail:'Your type. Your colour. Your call.'},
 {title:'Room to breathe.',detail:'Move the details. Keep the balance.'},
 {title:'There. That’s yours.',detail:'Same work. Your own expression.'},
] as const
// The last beat is a quiet content fade: reset the positions only once invisible.
const stageDurations=[2200,2800,2900,3000,2000,550]
export function ProductDemo({playRequest}:{playRequest:number}){
 const [step,setStep]=useState(4),[playing,setPlaying]=useState(false),[reduced,setReduced]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)
 const host=useRef<HTMLElement>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),request=useRef(0),wasPlaying=useRef(false)
 useEffect(()=>{const media=matchMedia('(prefers-reduced-motion: reduce)'),change=()=>{setReduced(media.matches);setPlaying(false);if(media.matches)setStep(4)};media.addEventListener('change',change);return()=>media.removeEventListener('change',change)},[])
 useEffect(()=>{if(playRequest!==request.current){request.current=playRequest;setStep(reduced?4:0);setPlaying(!reduced)}},[playRequest,reduced])
 useEffect(()=>{if(!playing)return;timer.current=setTimeout(()=>setStep(value=>(value+1)%stageDurations.length),stageDurations[step]);return()=>{if(timer.current)clearTimeout(timer.current)}},[playing,step])
 useEffect(()=>{
  if(!playing&&!wasPlaying.current)return
  wasPlaying.current=playing
  host.current?.querySelector('.demo-document')?.getAnimations({subtree:true}).forEach(animation=>{if(playing)animation.play();else animation.pause()})
 },[playing,step])
 useEffect(()=>{const observer=new IntersectionObserver(entries=>{if(!entries[0]?.isIntersecting)setPlaying(false)},{threshold:.1});if(host.current)observer.observe(host.current);const stop=()=>{if(document.hidden)setPlaying(false)};document.addEventListener('visibilitychange',stop);return()=>{observer.disconnect();document.removeEventListener('visibilitychange',stop)}},[])
 const stage=stages[Math.min(step,4)]??stages[4]
 return <section id="demo" ref={host} className="public-demo" aria-label="An invoice, becoming yours. Illustrative customization demonstration." data-step={step} data-playing={playing}>
  <div className="demo-film" data-character={step>=2} data-arranged={step>=3} data-resetting={step===5}>
   <div className="demo-film-caption" role="status" aria-live="polite" aria-atomic="true"><p>{stage.title}</p><span>{stage.detail}</span><div className="demo-film-beats" aria-hidden="true">{stages.map((item,index)=><i key={item.title} data-active={index===Math.min(step,4)} data-complete={index<step}/>)}</div></div>
   <div className="demo-film-page" role="img" aria-label="Sample invoice from North Studio to Willow Publishing. Editorial design: 720 dollars. Art direction: 480 dollars. Total: 1,200 US dollars. The demonstration customizes typography, accent colour and section positions.">
    <div className="demo-document" aria-hidden="true">
     <div className="demo-invoice-rule"/>
     <div className="demo-invoice-title demo-invoice-piece"><span className="demo-title-before">Invoice</span><span className="demo-title-after">Invoice</span><span className="demo-invoice-selection"><i/><i/><i/><i/></span></div>
     <div className="demo-invoice-meta demo-invoice-piece"><span>SAMPLE-014</span><span>Due 17 December 2026</span></div>
     <div className="demo-invoice-seller demo-invoice-piece"><span className="demo-invoice-label">From</span><strong>North Studio</strong><span>25 Garden Street<br/>Portland, Oregon</span></div>
     <div className="demo-invoice-client demo-invoice-piece"><span className="demo-invoice-label">Bill to</span><strong>Willow Publishing</strong><span>81 River Road<br/>Salem, Oregon</span></div>
     <div className="demo-invoice-items demo-invoice-piece"><div className="demo-invoice-table-head"><span>The work</span><span>Qty</span><span>Amount</span></div><div className="demo-invoice-row"><span>Editorial design</span><span>1</span><span>$720.00</span></div><div className="demo-invoice-row"><span>Art direction</span><span>1</span><span>$480.00</span></div></div>
     <div className="demo-invoice-total demo-invoice-piece"><span>Total due</span><strong>$1,200<span>USD</span></strong></div>
     <div className="demo-invoice-note demo-invoice-piece"><span>Good things, made together.</span><span>Bank transfer · SAMPLE-014</span></div>
     <div className="demo-invoice-footer"><span>North Studio</span><span>01 / 01</span></div>
     <div className="demo-invoice-guide"><span>Aligned</span></div>
    </div>
   </div>
   <div className="demo-film-controls"><span>Illustrative replay · Sample data</span><div className="demo-playback"><button type="button" disabled={reduced} aria-label={playing?'Pause demonstration':reduced?'Finished view. Reduced motion enabled.':'Play demonstration'} onClick={()=>{if(playing)setPlaying(false);else{if(step>=4)setStep(0);setPlaying(true)}}}>{playing?<Pause size={17} aria-hidden="true"/>:<Play size={17} aria-hidden="true"/>}<span>{playing?'Pause':reduced?'Finished view':'Play'}</span></button><button type="button" disabled={reduced} aria-label="Replay demonstration from the beginning" onClick={()=>{setStep(0);setPlaying(true)}}><RotateCcw size={17} aria-hidden="true"/></button></div></div>
  </div>
  <div className="demo-live-link"><Link className="text-link" to="/app/sample-editor" aria-describedby="landing-session-note">Open the sample editor<ArrowUpRight size={14} aria-hidden="true"/></Link><p id="landing-session-note">Sample data only. Changes aren’t saved and reset when you leave or reload.</p></div>
 </section>
}
const workflow=[{title:'Design',subtitle:'Make it look right.',detail:'Start with a template or a blank page. Find your type, your spacing, your own way of doing things.'},{title:'Fill',subtitle:'Get the details in.',detail:'Add the client, the work and the numbers. Your design stays yours as the invoice takes shape.'},{title:'Export',subtitle:'Ready to send.',detail:'Review the finished invoice and export a PDF. Selectable text, multiple pages, no connection needed after caching.'}]
export function Workflow(){
 const [active,setActive]=useState(0),root=useRef<HTMLElement>(null)
 useEffect(()=>{const observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting)setActive(Number((entry.target as HTMLElement).dataset.stage))},{rootMargin:'-25% 0px -45% 0px'});root.current?.querySelectorAll('[data-stage]').forEach(node=>observer.observe(node));return()=>observer.disconnect()},[])
 return <section className="public-workflow" ref={root} aria-labelledby="workflow-title"><h2 id="workflow-title">From idea to invoice.</h2><div className="workflow-composition"><div className="workflow-visual" data-active={active} aria-hidden="true"><div className="workflow-visual-heading"><span>{workflow[active]?.title}</span><span>{String(active+1).padStart(2,'0')} / 03</span></div><div className="workflow-paper"><Paper selected={active===0} moved styled/></div>{active===1&&<div className="workflow-detail"><span>Bill to</span><strong>Willow Publishing</strong><span>Editorial design · 1.25 × $84.99</span></div>}{active===2&&<div className="workflow-export"><FileText size={20}/><span>Invoice SAMPLE-001.pdf</span><Check size={17}/></div>}<div className="workflow-progress">{workflow.map((item,index)=><span key={item.title} data-active={index===active}/>)}</div></div><ol>{workflow.map((item,index)=><li key={item.title} data-stage={index} data-active={active===index}><span className="workflow-number">0{index+1}</span><div><h3>{item.title}</h3><h4>{item.subtitle}</h4><p>{item.detail}</p></div><div className="workflow-mobile-paper" aria-hidden="true"><Paper moved styled selected={index===0}/>{index===2&&<span><FileText size={17}/>PDF</span>}</div></li>)}</ol></div></section>
}
