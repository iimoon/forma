import {useRef,useEffect} from 'react'
import {Maximize,Minimize} from 'lucide-react'
import {usePortalTarget} from '../../components/ui/use-portal-target'
import {ThemeToggle} from '../../app/theme'
export function WorkspaceViewControls(){
 const full=usePortalTarget(),button=useRef<HTMLButtonElement>(null)
 useEffect(()=>{const restore=()=>requestAnimationFrame(()=>button.current?.focus({preventScroll:true}));document.addEventListener('fullscreenchange',restore);return()=>document.removeEventListener('fullscreenchange',restore)},[])
 return <><span className="workspace-theme-control"><ThemeToggle/></span><button ref={button} className="theme-toggle workspace-fullscreen-control" aria-label={full?'Exit fullscreen':'Fullscreen'} title={full?'Exit fullscreen':'Fullscreen'} onClick={()=>{const target=button.current?.closest<HTMLElement>('.template-studio,.invoice-editor');void(full?document.exitFullscreen():target?.requestFullscreen())?.catch(()=>{window.dispatchEvent(new Event('forma:fullscreen-failed'))})}}>{full?<Minimize size={18} aria-hidden="true"/>:<Maximize size={18} aria-hidden="true"/>}</button></>
}
