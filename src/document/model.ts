export const PT_PER_MM = 72 / 25.4
export const PAGE = { width: 210, height: 297, margin: 18 } as const
export type Box = { x: number; y: number; width: number; height: number }
export type Diagnostic = {
  code: string; severity: 'info' | 'warning' | 'critical' | 'error'; message: string;
  pageIndex?: number; sourceId: string; region?: Box; requiresAcknowledgement?: boolean;
}
export type TextRun = Box & {
  fontId?:string; kind: 'text'; id: string; sourceId: string; text: string;
  baseline: number; fontSize: number; color: string; protected: boolean;
  decoration?: boolean; layer?: 'background' | 'foreground';
  opacity?: number;
}
export type Shape = Box & {
  kind: 'shape'; id: string; sourceId: string; color: string;
  decoration: boolean; layer: 'background' | 'foreground';
  geometry?: 'ellipse'; cornerRadiusMm?:number; fill?:boolean;
  opacity?:number; stroke?:{ color:string; widthMm:number };
}
export type ImagePrimitive=Box & {kind:'image';id:string;sourceId:string;resourceId:string;dataUrl:string;paint:Box;clip:Box;opacity?:number;decoration:true;layer:'background'|'foreground'}
export type Primitive = (TextRun | Shape | ImagePrimitive) & { rotation?:import('./transforms').Rotation }
export type SectionFragment = Box & { sectionId: string; fragmentIndex: number }
export type ResolvedPage = { index: number; width: number; height: number; primitives: Primitive[]; sections: SectionFragment[]; printableBox?: Box; background?: string }
export type ResolvedDocument = {
  structuredOwners?:Readonly<Record<string,string>>;
  schemaVersion: 1; fixtureId: string; pages: ResolvedPage[];
  diagnostics: Diagnostic[]; fontId: string;
  exportKey?: string;
  invoice?: Readonly<{ id: string; revision: number; invoiceNumber: string; sellerName: string; clientName: string }>
}
