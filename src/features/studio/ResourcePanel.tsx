import {LoadingState} from '../../components/LoadingState'
import {useEffect,useRef,useState} from 'react'
import SignaturePad from 'signature_pad'
import {Button} from '../../components/ui/button'
import {importRaster,listAssets,hideAsset} from '../../services/persistence/assets'
import type {DesignSnapshotV2} from '../../domain/template/model'
import type {DesignCommand} from '../../domain/template/commands'
import type {RasterResource,DesignResource} from '../../domain/template/resources'
import {loadDesignFont} from '../../document/font-resources'
export function ResourcePanel({design,command,templateContext,disabled,pending,unapplied,select}:{design:DesignSnapshotV2;command:(command:DesignCommand,label:string)=>boolean;templateContext:boolean;disabled:boolean;pending:(label:string,value:boolean)=>void;unapplied:boolean;select:(id:string)=>void}) {
  const [assets,setAssets]=useState<RasterResource[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false),[purpose,setPurpose]=useState<DesignResource['purpose']>('logo'),[mode,setMode]=useState('upload'),[signature,setSignature]=useState('')
  const canvas=useRef<HTMLCanvasElement>(null),pad=useRef<SignaturePad|null>(null)
  const [assetsLoaded,setAssetsLoaded]=useState(false)
  const [lastInserted,setLastInserted]=useState<{id:string;name:string}|null>(null)
  const latestPending=useRef(pending)
  useEffect(()=>{latestPending.current=pending},[pending])
  useEffect(()=>{let active=true;void listAssets().then(values=>{if(active)setAssets(values)}).catch(()=>{if(active)setError('Local assets could not open. Existing invoice resources are retained.')}).finally(()=>{if(active)setAssetsLoaded(true)});return()=>{active=false}},[])
  useEffect(()=>{if(mode!=='draw'||purpose!=='signature'||!canvas.current)return;const surface=canvas.current,context=surface.getContext('2d')!
    const scale=()=>{const box=surface.getBoundingClientRect();if(box.width&&box.height)context.setTransform(surface.width/box.width,0,0,surface.height/box.height,0,0)}
    scale();const observer=new ResizeObserver(scale);observer.observe(surface)
    const instance=new SignaturePad(surface,{penColor:'#252525',backgroundColor:'rgba(255,255,255,0)'});pad.current=instance;const changed=()=>latestPending.current('signature',true);instance.addEventListener('beginStroke',changed);return()=>{observer.disconnect();instance.off();pad.current=null}},[mode,purpose])
  const insert=(asset:RasterResource)=>{
    if(disabled||templateContext&&!consent)return
    const {dataUrl,schemaVersion,...reference}=asset;void dataUrl;void schemaVersion
    const resources=[...(design.resources??[]).filter(value=>value.id!==asset.id),reference]
    const id=crypto.randomUUID(),width=asset.purpose==='signature'?55:asset.purpose==='watermark'?120:40,height=Math.min(60,width*asset.height/asset.width),logo=asset.purpose==='logo',watermark=asset.purpose==='watermark'
    const preceding=design.decorations.filter(element=>element.kind==='image'&&!['logo','watermark'].includes(design.resources?.find(resource=>resource.id===element.resourceId)?.purpose??'image')).reduce((sum,element)=>sum+(element.height.mode==='fixed'?element.height.mm:20)+4,0)
    const lower=Math.min(design.page.heightMm-design.page.margins.top-design.page.margins.bottom-height,180+preceding)
    const decoration={id,name:asset.name,kind:'image' as const,resourceId:asset.id,fit:'contain' as const,visible:true,locked:false,aspectLocked:true,xMm:logo?152:watermark?30:0,yMm:logo?18:watermark?70:lower,width:{mode:'fixed' as const,mm:width},height:{mode:'fixed' as const,mm:Math.max(0.1,height)},anchor:{kind:'page' as const,scope:logo||watermark?'all' as const:'first' as const,referenceBox:logo?'page' as const:'printable' as const},layer:watermark?'background' as const:'foreground' as const,zIndex:0,...(watermark?{opacity:0.15}:{})}
    const accepted=command({kind:'replace-design',design:{...design,resources,decorations:[...design.decorations,decoration]}},'Insert local resource')
    if(accepted){pending('signature',false);setLastInserted({id,name:asset.name})}
    else setError('The asset is saved locally, but insertion could not commit. Your signature draft remains here; resolve the design error before retrying.')
  }
  const upload=async(file:File,kind=purpose)=>{
    if(disabled||templateContext&&!consent)return
    setBusy(true);pending('resource',true);setError('')
    try{const asset=await importRaster(file,kind);insert(asset);setAssets(await listAssets())}catch(error){setError(error instanceof Error?error.message:'Image import failed. No invoice data was replaced.')}finally{setBusy(false);pending('resource',false)}
  }
  const finishSignature=async()=>{
    let element:HTMLCanvasElement
    if(mode==='draw'){if(!pad.current||pad.current.isEmpty()){setError('Draw a signature, or choose Type or Upload.');return}element=canvas.current!}
    else {if(!signature.trim()){setError('Enter a signature name.');return}await loadDesignFont('noto-sans-latin-italic');element=document.createElement('canvas');element.width=1000;element.height=220;const context=element.getContext('2d')!;context.font='64px noto-sans-latin-italic';context.fillStyle='#252525';context.fillText(signature,20,130,960)}
    const blob=await new Promise<Blob|null>(resolve=>element.toBlob(resolve,'image/png'));if(blob)await upload(new File([blob],`Visual signature - ${mode==='type'?signature.slice(0,60):'drawn'}.png`,{type:'image/png'}),'signature')
  }
  const blocked=disabled||busy||templateContext&&!consent
  return <div className="resource-panel"><p className="studio-hint">Local images and visual signatures. These marks do not provide cryptographic signing.</p>
    <div className="resource-status-slot">{busy&&<LoadingState kind="notice" label="Validating and saving image locally…" longLabel="Still processing the image. Keep this tab open until it finishes."/>}</div>
    {templateContext&&<label className="studio-check"><input type="checkbox" checked={consent} onChange={event=>setConsent(event.target.checked)}/>I consent to including this branding or signature in a reusable template</label>}
    <label className="studio-field">Resource category<select value={purpose} onChange={event=>{setPurpose(event.target.value as typeof purpose);pending('signature',false)}}>{['logo','image','stamp','seal','watermark','signature'].map(value=><option key={value}>{value}</option>)}</select></label>
    {purpose==='signature'&&<label className="studio-field">Signature method<select value={mode} onChange={event=>{setMode(event.target.value);pending('signature',false)}}><option value="upload">Upload</option><option value="type">Type</option><option value="draw">Draw</option></select></label>}
    {(purpose!=='signature'||mode==='upload')&&<label className="studio-field">Upload PNG or JPEG<input type="file" accept="image/png,image/jpeg" disabled={blocked} onChange={event=>{const file=event.target.files?.[0];if(file)void upload(file);event.target.value=''}}/></label>}
    {purpose==='signature'&&mode==='type'&&<label className="studio-field">Signature name<input value={signature} maxLength={100} onChange={event=>{setSignature(event.target.value);pending('signature',true)}}/></label>}
    {purpose==='signature'&&mode==='draw'&&<><canvas ref={canvas} width={1000} height={300} className="signature-pad" aria-label="Draw visual signature"/><Button variant="outline" onClick={()=>{pad.current?.clear();pending('signature',false)}}>Clear signature</Button><p className="studio-hint">Typing or uploading provides an alternative to drawing.</p></>}
    {purpose==='signature'&&mode!=='upload'&&<Button disabled={blocked} onClick={()=>void finishSignature().catch(error=>setError(error instanceof Error?error.message:'Signature could not be created.'))}>Insert visual signature</Button>}
    {purpose==='signature'&&mode!=='upload'&&<Button variant="ghost" onClick={()=>{setSignature('');pad.current?.clear();pending('signature',false)}}>Discard signature draft</Button>}
    {error&&<p role="alert" className="field-error">{error}</p>}
    {lastInserted&&design.decorations.some(element=>element.id===lastInserted.id)&&<Button variant="outline" disabled={disabled||busy||unapplied} onClick={()=>select(lastInserted.id)}>Edit {lastInserted.name}</Button>}
    <details><summary>Reusable local assets ({assetsLoaded?assets.length:'…'})</summary>{!assetsLoaded&&<LoadingState kind="resources" label="Reading local image library…"/>}<p className="studio-hint">Removing an item from this list retains bytes used by existing invoices and recovery.</p>{assets.map(asset=><div className="resource-row" role="group" aria-label={asset.name} key={asset.id}><img src={asset.dataUrl} width={64} height={48} alt={asset.name}/><span>{asset.name}</span><Button variant="outline" disabled={blocked||design.decorations.length>=50} onClick={()=>insert(asset)}>Insert</Button><Button variant="ghost" disabled={busy} onClick={()=>void hideAsset(asset.id).then(()=>{setAssets(values=>values.filter(value=>value.id!==asset.id));setError('')}).catch(()=>setError('The asset could not be removed from the library. It and all invoice references are retained. Try again.'))}>Remove from library</Button></div>)}</details>
  </div>
}
