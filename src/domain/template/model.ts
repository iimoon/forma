import { z } from 'zod'
import { colorSlots } from './color-slots'
import { resourceSchema } from './resources'

export const stableIdSchema = z.string().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
const mm = (min: number, max: number) => z.number().finite().min(min).max(max)
export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/)
export const typographySchema = z.object({
  fontId: z.enum(['noto-sans-latin-regular','noto-sans-latin-semibold','noto-sans-latin-italic','lora-latin-regular','noto-sans-latin-bold','noto-sans-latin-bold-italic','lora-latin-bold','lora-latin-italic','lora-latin-bold-italic']), fontSizePt: mm(6, 48),
  lineHeight: mm(1, 2), color: colorSchema,
}).strict()
export const sectionKindSchema = z.enum(['identity', 'dates', 'seller', 'client', 'items-totals', 'notes', 'payment'])
export const sectionDefinitionSchema = z.object({
  id: stableIdSchema, kind: sectionKindSchema, visible: z.boolean(),
  alignment: z.enum(['start', 'center', 'end']),
  typography: typographySchema,
  spacing: z.object({ beforeMm: mm(0, 40), afterMm: mm(0, 40), insetMm: mm(0, 20) }).strict(),
}).strict()
export type SectionDefinition = z.infer<typeof sectionDefinitionSchema>

export const structuredFrameSchema=z.object({
  anchor:z.discriminatedUnion('kind',[
    z.object({kind:z.literal('page'),index:z.number().int().min(0).max(99)}).strict(),
    z.object({kind:z.literal('after'),sectionId:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]*(?::totals)?$/)}).strict(),
  ]),
  xMm:mm(0,209),yMm:mm(0,296),widthMm:mm(10,210),
  continuation:z.object({topMm:mm(0,296),bottomMm:mm(1,297)}).strict(),
}).strict().superRefine((frame,context)=>{
  if(frame.xMm+frame.widthMm>210||frame.continuation.topMm>=frame.continuation.bottomMm)context.addIssue({code:'custom',message:'Frame width must fit the page and continuation must leave positive content height.'})
})
export type StructuredFrame=z.infer<typeof structuredFrameSchema>
export const freeformLayoutSchema=z.object({version:z.literal(1),mode:z.enum(['flow','freeform']),
  frames:z.record(stableIdSchema,structuredFrameSchema),
  totals:z.object({xMm:mm(-210,210),gapMm:mm(0,100),widthMm:mm(10,210),alignment:z.enum(['start','center','end']),labelOffsetMm:mm(0,210).optional()}).strict(),
}).strict()

const anchorSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('page'), scope: z.enum(['first', 'all','specific']),index:z.number().int().min(0).max(99).optional(), referenceBox: z.enum(['page', 'printable']) }).strict().superRefine((anchor,context)=>{if((anchor.scope==='specific')!==(anchor.index!==undefined))context.addIssue({code:'custom',message:'A specific-page anchor needs exactly one bounded page index.'})}),
  z.object({ kind: z.literal('section'), sectionId: stableIdSchema, fragment: z.literal('first') }).strict(),
])
const dimensionSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('fixed'), mm: mm(0.1, 300) }).strict(),
  // Ratio uses the same axis of the resolved reference box. It never changes flow.
  z.object({ mode: z.literal('reference'), ratio: mm(0.01, 1), insetMm: mm(0, 20) }).strict(),
])
const decorationBase = {
  id: stableIdSchema, name: z.string().min(1).max(100), visible: z.boolean(), locked: z.boolean(),
  anchor: anchorSchema, xMm: mm(-300, 300), yMm: mm(-300, 300),
  width: dimensionSchema, height: dimensionSchema,
  layer: z.enum(['background', 'foreground']), zIndex: z.number().int().min(0).max(99),
  opacity: mm(0, 1).optional(),
  rotation: mm(-180,180).optional(),
  aspectLocked:z.boolean().optional(),
}
const shapeStyle = { fill: z.union([colorSchema, z.literal('none')]), stroke: z.object({ color:colorSchema, widthMm:mm(0.1, 8) }).strict().optional() }
// Rotation is bounded in the common base; image resources and additional fonts
// remain behind their separate 3E validation/rendering gates.
export const decorationDefinitionSchema = z.discriminatedUnion('kind', [
  z.object({...decorationBase,kind:z.literal('image'),resourceId:z.string().regex(/^[a-f0-9]{64}$/),fit:z.enum(['contain','cover']),crop:z.object({x:mm(0,1),y:mm(0,1),width:mm(0.01,1),height:mm(0.01,1)}).strict().optional()}).strict(),
  z.object({ ...decorationBase, kind: z.literal('rectangle'), ...shapeStyle, cornerRadiusMm:mm(0, 50).optional() }).strict(),
  z.object({ ...decorationBase, kind: z.literal('ellipse'), ...shapeStyle }).strict(),
  z.object({ ...decorationBase, kind: z.literal('divider'), color: colorSchema, thicknessMm: mm(0.1, 5), orientation: z.enum(['horizontal', 'vertical']), dashMm:mm(0.5, 20).optional() }).strict(),
  z.object({ ...decorationBase, kind: z.literal('text'), text: z.string().max(2000), typography: typographySchema, alignment: z.enum(['start', 'center', 'end']) }).strict(),
])
export type DecorationDefinition = z.infer<typeof decorationDefinitionSchema>

export const designSnapshotV2Schema = z.object({
  schemaVersion: z.literal(2), id: stableIdSchema,
  // A compatibility preset records existing header/footer/table metrics; it is
  // not a second pagination engine. Changing to flow-v2 is an explicit command.
  layoutPreset: z.enum(['forma-classic-v1', 'flow-v2']),
  // Independently versioned capability. Omitted snapshots retain the exact v2
  // flow contract; older clients reject/preserve unsupported capability records.
  layout:freeformLayoutSchema.optional(),
  page: z.object({
    size: z.literal('A4'), widthMm: z.literal(210), heightMm: z.literal(297),
    margins: z.object({ top: mm(0, 50), right: mm(0, 50), bottom: mm(0, 50), left: mm(0, 50) }).strict(),
    background: colorSchema,
  }).strict(),
  typography: typographySchema,
  table: z.object({
    descriptionFraction: mm(0.5, 0.8), quantityFraction: mm(0.08, 0.25),
    headerFontSizePt: mm(6, 24), bodyFontSizePt: mm(6, 24), totalFontSizePt: mm(6, 48),
    cellPaddingMm: mm(0, 8), minimumRowHeightMm: mm(4, 30),
    headerFill: colorSchema, ruleColor: colorSchema, ruleThicknessMm: mm(0, 2),
    amountAlignment: z.literal('end'), repeatHeader: z.literal(true),
    // Omitted Classic values retain exact historical geometry. New starters
    // declare their intent; this never changes description or amount alignment.
    totalLabelAlignment: z.enum(['start', 'center', 'end']).optional(),
  }).strict(),
  sections: z.array(sectionDefinitionSchema).max(7),
  decorations: z.array(decorationDefinitionSchema).max(50),
  resources:z.array(resourceSchema).max(30).optional(),
  // Literals are retained as validated paint fallbacks; links are explicit and
  // must agree with their token. Old snapshots omit both fields unchanged.
  palette:z.array(z.object({id:stableIdSchema,name:z.string().trim().min(1).max(50),color:colorSchema}).strict()).max(32).optional(),
  colorLinks:z.array(z.object({slot:z.string().min(1).max(110),tokenId:stableIdSchema}).strict()).max(120).optional(),
}).strict().superRefine((design, context) => {
  if(design.layout){
    const frames=design.layout.frames
    if(design.layout.mode==='freeform')for(const section of design.sections)if(!Object.hasOwn(frames,section.id))context.addIssue({code:'custom',path:['layout','frames',section.id],message:'Every Freeform section requires an explicit frame.'})
    for(const [id,frame] of Object.entries(frames)){
      if(!design.sections.some(section=>section.id===id))context.addIssue({code:'custom',path:['layout','frames',id],message:'Frame must belong to a section.'})
      if(frame.anchor.kind==='after'){
        const reference=frame.anchor.sectionId.replace(/:totals$/,''),isTotals=frame.anchor.sectionId.endsWith(':totals')
        if(!design.sections.some(section=>section.id===reference&&(!isTotals||section.kind==='items-totals')))context.addIssue({code:'custom',path:['layout','frames',id],message:'Frame attachment must reference an existing section or its totals.'})
      }
      const visited=new Set<string>([id]);let next:StructuredFrame|undefined=frame
      while(next?.anchor.kind==='after'){
        const parent:string=next.anchor.sectionId.replace(/:totals$/,'')
        if(visited.has(parent)){context.addIssue({code:'custom',path:['layout','frames',id],message:'Frame attachments cannot contain cycles.'});break}
        visited.add(parent);next=Object.hasOwn(frames,parent)?frames[parent]:undefined
      }
    }
  }
  if(new Set(design.resources?.map(resource=>resource.id)).size!==(design.resources?.length??0))context.addIssue({code:'custom',path:['resources'],message:'Resource IDs must be unique.'})
  for(const element of design.decorations)if(element.kind==='image'){
    if(!design.resources?.some(resource=>resource.id===element.resourceId))context.addIssue({code:'custom',path:['decorations'],message:'Image requires a snapshot-owned resource reference.'})
    if(element.crop&&(element.crop.x+element.crop.width>1||element.crop.y+element.crop.height>1))context.addIssue({code:'custom',path:['decorations'],message:'Crop must stay inside the image.'})
  }
  const palette=design.palette??[],links=design.colorLinks??[],slots=colorSlots(design)
  if(new Set(palette.map(token=>token.id)).size!==palette.length||new Set(palette.map(token=>token.name.toLowerCase())).size!==palette.length)context.addIssue({code:'custom',path:['palette'],message:'Color IDs and names must be unique.'})
  if(new Set(links.map(link=>link.slot)).size!==links.length)context.addIssue({code:'custom',path:['colorLinks'],message:'A color property may have only one link.'})
  for(const link of links){const token=palette.find(token=>token.id===link.tokenId),slot=slots.get(link.slot)
    if(!token||!slot||slot.value.toLowerCase()!==token.color.toLowerCase())context.addIssue({code:'custom',path:['colorLinks'],message:'Color links must reference an existing color/property and match its literal fallback.'})
  }
  const ids = [...design.sections, ...design.decorations].map(value => value.id)
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', path: ['sections'], message: 'Section and decoration IDs must be unique within the design.' })
  if (new Set(design.sections.map(section => section.kind)).size !== design.sections.length) context.addIssue({ code: 'custom', path: ['sections'], message: 'Each section kind may appear at most once; items and totals are one group.' })
  for (const [index, decoration] of design.decorations.entries()) {
    const anchor = decoration.anchor
    if (anchor.kind === 'section' && !design.sections.some(section => section.id === anchor.sectionId)) {
      context.addIssue({ code: 'custom', path: ['decorations', index, 'anchor'], message: 'Anchor must reference an existing section definition. Hidden sections remain valid references.' })
    }
  }
  if (design.table.descriptionFraction + design.table.quantityFraction > 0.9) context.addIssue({ code: 'custom', path: ['table'], message: 'Reserve at least 10% of table width for amounts.' })
  const items = design.sections.findIndex(section => section.kind === 'items-totals')
  const payment = design.sections.findIndex(section => section.kind === 'payment')
  if (items >= 0 && payment >= 0 && payment < items) context.addIssue({ code: 'custom', path: ['sections'], message: 'Payment must follow items and totals.' })
})
export type DesignSnapshotV2 = z.infer<typeof designSnapshotV2Schema>

export const templateRecordSchema = z.object({
  schemaVersion: z.literal(1), id: z.string().uuid(), name: z.string().trim().min(1).max(100),
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  createdAt: z.string().datetime(), updatedAt: z.string().datetime(), design: designSnapshotV2Schema,
}).strict().superRefine((record, context) => {
  if (Date.parse(record.updatedAt) < Date.parse(record.createdAt)) context.addIssue({ code: 'custom', path: ['updatedAt'], message: 'Update time precedes creation time.' })
})
export type TemplateRecord = z.infer<typeof templateRecordSchema>
