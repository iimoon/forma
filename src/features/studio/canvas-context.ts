import { createContext } from 'react'
import type { DesignSnapshotV2,SectionDefinition } from '../../domain/template/model'
import type { DesignCommand } from '../../domain/template/commands'
import type {ResolvedDocument} from '../../document/model'
import type {ElementPreset} from '../../domain/template/elements'
import type {ViewSettings} from '../../editor/view-settings'
export const CanvasContext = createContext<null | {touchMode?:'move'|'resize'|'rotate';editContent?: (kind:SectionDefinition['kind'])=>void;design:DesignSnapshotV2; selection:string; select:(id:string,additive?:boolean,pageIndex?:number)=>void; selections:readonly string[];selectionPage:number;selectMany:(ids:readonly string[],pageIndex:number)=>void;document:ResolvedDocument|null; blocked:boolean;startTour?:()=>void; gesture:(active:boolean,owner?:string)=>void; command:(command:DesignCommand,label:string)=>boolean; resolved:(document:ResolvedDocument,flowTop:number)=>void; requestMode:(mode:'flow'|'freeform')=>void;geometryReady:boolean;tool:'select'|'text';setTool:(tool:'select'|'text')=>void;insert:(preset:ElementPreset,point?:{x:number;y:number},pageIndex?:number)=>void;panelsVisible:boolean;togglePanels:()=>void;showProperties:()=>void;settings:ViewSettings;setSettings:(settings:ViewSettings)=>void}>(null)
