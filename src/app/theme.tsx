import {useSyncExternalStore} from 'react'
import {Sun,Moon} from 'lucide-react'
const key='forma:theme:v1',media=window.matchMedia('(prefers-color-scheme: dark)')
let explicit:string|null=null
try{explicit=localStorage.getItem(key)}catch{/* Optional preference storage. */}
let theme=explicit==='light'||explicit==='dark'?explicit:media.matches?'dark':'light'
const listeners=new Set<()=>void>()
function apply(){document.documentElement.dataset.theme=theme;document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='dark'?'#222526':'#f6f5f2');listeners.forEach(listener=>listener())}
apply()
media.addEventListener('change',()=>{if(explicit!=='light'&&explicit!=='dark'){theme=media.matches?'dark':'light';apply()}})
window.addEventListener('storage',event=>{if(event.key===key){explicit=event.newValue;theme=explicit==='light'||explicit==='dark'?explicit:media.matches?'dark':'light';apply()}})
export function ThemeToggle(){const current=useSyncExternalStore(listener=>{listeners.add(listener);return()=>listeners.delete(listener)},()=>theme)
 return <button className="theme-toggle" type="button" aria-label={`Switch to ${current==='dark'?'light':'dark'} theme`} title={`Switch to ${current==='dark'?'light':'dark'} theme`} onClick={()=>{explicit=theme=theme==='dark'?'light':'dark';try{localStorage.setItem(key,theme)}catch{/* Keep the session preference. */}apply()}}>{current==='dark'?<Sun size={18} aria-hidden="true"/>:<Moon size={18} aria-hidden="true"/>}</button>
}
