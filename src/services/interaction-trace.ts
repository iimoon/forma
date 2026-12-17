// Opt-in, bounded local diagnostics. Call sites pass event names, enums and numbers
// only: never document contents, record IDs or customer data. No storage/network.
export type InteractionReceipt = {event:string;at:number;[field:string]:string|number|boolean|undefined}
type TraceWindow = Window & {__FORMA_INTERACTION_TRACE__?:InteractionReceipt[]}
export function traceInteraction(event:string, fields:Record<string,string|number|boolean|undefined>={}) {
  if(typeof window==='undefined')return
  const trace=(window as TraceWindow).__FORMA_INTERACTION_TRACE__
  if(!Array.isArray(trace))return
  trace.push({event,at:performance.now(),...fields})
  if(trace.length>1000)trace.splice(0,trace.length-1000)
}
