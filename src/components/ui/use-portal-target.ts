import {useSyncExternalStore} from 'react'
const subscribe=(callback:()=>void)=>{document.addEventListener('fullscreenchange',callback);return()=>document.removeEventListener('fullscreenchange',callback)}
export function usePortalTarget(){return useSyncExternalStore(subscribe,()=>document.fullscreenElement as HTMLElement|null)??undefined}
