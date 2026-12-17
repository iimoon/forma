import { assetError, lineMinor, money, totalMinor } from '../domain/model'
import { documentInputSchema, financialCompatibilityErrors, type DocumentInput } from './input'
import { PAGE, type ResolvedDocument, type ResolvedPage, type TextRun,type Primitive } from './model'
import type { TextMeasurer } from './text'
import { analyzeCollisions } from './collisions'
import { validateExportDesign } from '../domain/template/validation'
import type { SectionDefinition } from '../domain/template/model'
import { flowSections, tableMetrics,pageFlowTop } from './design-parameters'
import { appendDecorations } from './decorations'
import { formatCurrencyMinor } from '../domain/invoice/financials'

export function resolveDocument(input: DocumentInput, baseMeasurer: TextMeasurer): ResolvedDocument {
  let measurer=baseMeasurer
  const document: ResolvedDocument = { schemaVersion: 1, fixtureId: input.id, pages: [], diagnostics: [], fontId: measurer.fontId }
  const parsed = documentInputSchema.safeParse(input)
  if (!parsed.success) {
    document.diagnostics.push({ code: 'INVALID_DOCUMENT', severity: 'error', sourceId: input.id, message: parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ') })
    return document
  }
  const fixture = parsed.data
  const invoice = fixture.invoice
  const design = fixture.design, classic = !design || design.layoutPreset === 'forma-classic-v1'
  const margins = design?.page.margins ?? { top: PAGE.margin, right: PAGE.margin, bottom: PAGE.margin, left: PAGE.margin }
  const globalLeft=margins.left,globalRight=PAGE.width-margins.right,globalBottom=PAGE.height-margins.bottom
  let LEFT = globalLeft, RIGHT = globalRight, BOTTOM = globalBottom
  const free=design?.layout?.mode==='freeform'
  let continuationTop=pageFlowTop(design,measurer)
  const globalStyle = design?.typography
  const headerScale = (globalStyle?.fontSizePt ?? 10) / 10
  const headerLineHeight = globalStyle?.lineHeight ?? 1
  const titleOffset = Math.max(10, 2 + measurer.lineHeight(9 * headerScale) * headerLineHeight + 3)
  let contentTop = pageFlowTop(design,measurer)
  if (design) {
    if (measurer.fontId !== design.typography.fontId) document.diagnostics.push({ code: 'FONT_MISMATCH', severity: 'error', sourceId: design.id, message: 'Design and measurement font identities differ.' })
    const validation = validateExportDesign(design, { notes: fixture.notes, paymentInstructions: invoice?.paymentInstructions ?? '' })
    for (const issue of validation.issues) if (issue.code !== 'MISSING_ANCHOR') document.diagnostics.push({ code: issue.code, severity: issue.severity,
      sourceId: issue.sourceId, message: issue.message, ...(issue.requiresAcknowledgement ? { requiresAcknowledgement: true } : {}) })
  }
  if (invoice) {
    const errors = financialCompatibilityErrors(fixture.items)
    if (!fixture.invoiceNumber.trim()) errors.push('Invoice number is required.')
    if (errors.length) {
      document.diagnostics.push(...errors.map(message => ({ code: 'FINANCIAL_COMPATIBILITY', severity: 'error' as const, sourceId: fixture.id, message })))
      return document
    }
    if (totalMinor(fixture.items).toFixed(0) !== (invoice.financial?.subtotalMinor ?? invoice.totalMinor)) {
      document.diagnostics.push({ code: 'TOTAL_MISMATCH', severity: 'error', sourceId: fixture.id, message: 'Domain and resolved invoice totals disagree. Export blocked.' })
      return document
    }
    document.invoice = Object.freeze({ id: fixture.id, revision: invoice.revision, invoiceNumber: fixture.invoiceNumber, sellerName: invoice.seller.name, clientName: invoice.client.name })
  }
  const diagnose = (text: string, sourceId: string) => {
    for (const glyph of measurer.diagnostics(text)) {
      if (!document.diagnostics.some(d => d.code === glyph.reason && d.sourceId === sourceId && d.message.includes(glyph.codePoint))) document.diagnostics.push({ code: glyph.reason, severity: 'error', sourceId, message: `${glyph.codePoint} “${glyph.character}”: ${glyph.reason}. Use a supported Latin glyph or another font.` })
    }
  }
  let page: ResolvedPage = { index: 0, width: PAGE.width, height: PAGE.height, primitives: [], sections: [] }
  let y: number = PAGE.margin
  let sequence = 0
  const endpoints=new Map<string,{pageIndex:number;x:number;y:number;width:number;height:number}>()
  const structuredOwners:Record<string,string>={}
  let activeOwner:string|undefined
  const addPrimitive=(primitive:Primitive)=>{page.primitives.push(primitive);if(free&&activeOwner&&primitive.sourceId!=='header'&&primitive.sourceId!=='footer')structuredOwners[primitive.id]=activeOwner}
  const textLine = (text: string, x: number, top: number, size: number, sourceId: string, protectedField = false, color = '#252525', lineHeight = 1) => {
    diagnose(text, sourceId)
    const width = measurer.width(text, size)
    const run: TextRun = { kind: 'text', id: `text-${sequence++}`, sourceId, text, x, y: top, width, height: measurer.lineHeight(size) * lineHeight, baseline: top + measurer.ascent(size), fontSize: size, color, protected: protectedField,...(measurer.fontId!==baseMeasurer.fontId?{fontId:measurer.fontId}:{}) }
    const furniture=sourceId==='header'||sourceId==='footer'
    if (x + width > (free&&furniture?globalRight:RIGHT) + 0.01 || x < (free&&furniture?globalLeft:LEFT) - 0.01) document.diagnostics.push({ code: 'TEXT_OVERFLOW', severity: 'error', sourceId, pageIndex: page.index, region: run, message: 'Text exceeds the printable width; shorten it or change layout.' })
    if (design && (top < 0 || top + run.height > PAGE.height + 1e-8)) document.diagnostics.push({ code: 'TEXT_OVERFLOW', severity: 'error', sourceId, pageIndex: page.index, region: run, message: 'Text exceeds the physical page height; change layout or typography.' })
    if (design && !free && sourceId !== 'header' && sourceId !== 'footer' && (top < margins.top - 1e-8 || top + run.height > BOTTOM + 1e-8)) document.diagnostics.push({ code: 'FLOW_OVERFLOW', severity: 'error', sourceId, pageIndex: page.index, region: run, message: 'Flow content exceeds its printable vertical area. Change layout or typography.' })
    addPrimitive(run)
  }
  const newPage = (requested?:number) => {
    const index=requested??(free&&document.pages.length?page.index+1:document.pages.length)
    if(free&&index>99){if(!document.diagnostics.some(issue=>issue.code==='PAGE_LIMIT'))document.diagnostics.push({code:'PAGE_LIMIT',severity:'error',sourceId:design!.id,message:'This layout exceeds the 100-page safety limit. Widen frames or reduce spacing; content was retained.'});return false}
    for(let next=document.pages.length;next<=index;next++){
    page = { index: next, width: PAGE.width, height: PAGE.height, primitives: [], sections: [] }
    if (design) {
      page.printableBox = { x: globalLeft, y: margins.top, width: globalRight - globalLeft, height: globalBottom - margins.top }
      if (design.page.background.toLowerCase() !== '#ffffff') page.background = design.page.background
    }
    document.pages.push(page)
    if (classic) {
      const sectionMeasurer=measurer;measurer=baseMeasurer
      const chromeColor = globalStyle && globalStyle.color !== '#252525' ? globalStyle.color : '#62685e'
      textLine(invoice ? 'FORMA' : 'FORMA / CREATIVE SERVICES', globalLeft, margins.top + 2, 9 * headerScale, 'header', false, chromeColor, headerLineHeight)
      textLine('Invoice', globalLeft, margins.top + titleOffset, 25 * headerScale, 'header', false, globalStyle?.color, headerLineHeight)
      if (!invoice) {
        textLine(fixture.invoiceNumber, 135, 29, 10, 'invoice-number', true)
        textLine('Issued 17 Nov 2026 · Due 01 Dec 2026', 115, 39, 8, 'dates')
      }
      measurer=sectionMeasurer
    }
    }
    page=document.pages[index]!
    y = free?continuationTop:contentTop
    return true
  }
  const section = (id: string, top: number, height: number, x = LEFT, width = RIGHT - LEFT) => {
    const fragments = document.pages.flatMap(p => p.sections).filter(s => s.sectionId === id)
    page.sections.push({ sectionId: id, fragmentIndex: fragments.length, x, y: top, width, height })
    endpoints.set(id,{pageIndex:page.index,x,y:top,width,height})
  }
  const ensure = (height: number) => y + height > BOTTOM + 1e-8 ? newPage() : true
  const block = (definition: SectionDefinition, content: string, protectedField = false) => {
    const id = definition.id, sourceId = definition.kind === 'identity' ? 'invoice-number' : id
    const { fontSizePt: size, lineHeight, color } = definition.typography
    const x = LEFT + definition.spacing.insetMm, width = RIGHT - LEFT - definition.spacing.insetMm * 2
    if(!(width>0)){document.diagnostics.push({code:'INVALID_FRAME_WIDTH',severity:'error',sourceId:id,message:'Section insets leave no content width. Widen the frame or reduce its insets.'});return}
    diagnose(content, sourceId)
    const lines = measurer.wrap(content, width, size)
    const lh = measurer.lineHeight(size) * lineHeight
    let fragmentTop = y
    let count = 0
    for (const line of lines) {
      if (y + lh > BOTTOM) { if (count) section(id, fragmentTop, y - fragmentTop, x, width); if(lh>BOTTOM-contentTop){document.diagnostics.push({code:'UNPRINTABLE_FRAME',severity:'error',sourceId:id,message:'A text line cannot fit the continuation frame. Increase its height or reduce typography.'});break}if(!newPage())break; fragmentTop = y; count = 0 }
      const offset = definition.alignment === 'end' ? width - line.width : definition.alignment === 'center' ? (width - line.width) / 2 : 0
      textLine(line.text, x + offset, y, size, sourceId, protectedField, color, lineHeight)
      y += lh; count++
    }
    if (count) section(id, fragmentTop, y - fragmentTop, x, width)
    else if(free)endpoints.set(id,{pageIndex:page.index,x,y:fragmentTop,width,height:0})
    y += definition.spacing.afterMm
  }
  newPage()
  const partyText = (label: string, party: { name: string; address: string; email: string }) => [label, party.name, party.address, party.email].filter(Boolean).join('\n')
  if (contentTop >= BOTTOM) document.diagnostics.push({ code: 'UNPRINTABLE_LAYOUT', severity: 'error', sourceId: design?.id ?? fixture.id, message: 'Page furniture leaves no printable flow area.' })
  for (const definition of flowSections(fixture)) {
    if (!definition.visible) continue
    measurer=baseMeasurer.faces?.get(definition.typography.fontId)??baseMeasurer
    if(measurer.fontId!==definition.typography.fontId&&design){document.diagnostics.push({code:'FONT_MISMATCH',severity:'error',sourceId:definition.id,message:'The section font is unavailable. Load its genuine local face before export.'});continue}
    activeOwner=definition.id
    const id = definition.kind
    if(free){
      const frame=design!.layout!.frames[definition.id]
      if(!frame){document.diagnostics.push({code:'MISSING_FRAME',severity:'error',sourceId:definition.id,message:'This visible section needs a Freeform frame.'});continue}
      LEFT=frame.xMm;RIGHT=frame.xMm+frame.widthMm;BOTTOM=frame.continuation.bottomMm
      contentTop=continuationTop=frame.continuation.topMm
      const anchor=frame.anchor,reference=anchor.kind==='after'?endpoints.get(anchor.sectionId):undefined
      if(anchor.kind==='after'&&!reference){document.diagnostics.push({code:'MISSING_FRAME_ANCHOR',severity:'error',sourceId:definition.id,message:'The attached structured section is hidden or absent. Choose a page or another section.'});continue}
      newPage(anchor.kind==='page'?anchor.index:reference!.pageIndex)
      y=frame.yMm+(reference?reference.y+reference.height:0)
      if(id==='payment'&&invoice&&!invoice.paymentInstructions)endpoints.set(definition.id,{pageIndex:page.index,x:LEFT,y,width:RIGHT-LEFT,height:0})
    }
    if (id === 'payment' && invoice && !invoice.paymentInstructions) continue
    let reserve = classic ? id === 'client' ? 30 : id === 'notes' ? 15 : id === 'payment' ? 20 : 0 : measurer.lineHeight(definition.typography.fontSizePt) * definition.typography.lineHeight
    if (id === 'items-totals') {
      const width = RIGHT - LEFT - definition.spacing.insetMm * 2
      const metrics = tableMetrics(fixture, width, definition, measurer)
      reserve = metrics.headerAdvance + metrics.minimumRow + 3
      const descriptionWidth = metrics.descriptionCell - metrics.padding * 2
      if (!classic && fixture.items[0] && descriptionWidth > 0) {
        const firstHeight = Math.max(metrics.minimumRow, measurer.wrap(fixture.items[0].description, descriptionWidth, metrics.bodySize).length * measurer.lineHeight(metrics.bodySize) * metrics.lineHeight + metrics.rowExtra)
        if (firstHeight <= BOTTOM - contentTop - metrics.headerAdvance) reserve = Math.max(reserve, metrics.headerAdvance + firstHeight)
      }
    }
    if (design && definition.spacing.beforeMm + measurer.lineHeight(definition.typography.fontSizePt) * definition.typography.lineHeight > BOTTOM - contentTop &&(!free||y+definition.spacing.beforeMm+measurer.lineHeight(definition.typography.fontSizePt)*definition.typography.lineHeight>BOTTOM)) {
      document.diagnostics.push({ code: 'SECTION_SPACING_OVERFLOW', severity: 'error', sourceId: definition.id, message: 'Section leading space and one line cannot fit on a fresh page.' })
    }
    if (reserve || definition.spacing.beforeMm) ensure(reserve + definition.spacing.beforeMm)
    y += definition.spacing.beforeMm
    if (id === 'identity') block(definition, `Invoice ${fixture.invoiceNumber}`, true)
    if (id === 'dates' && invoice) block(definition, `Issued ${invoice.issueDate} · Due ${invoice.dueDate}`, true)
    if (id === 'seller' && invoice) block(definition, partyText('From', invoice.seller))
    if (id === 'client') block(definition, invoice ? partyText('Bill to', invoice.client) : fixture.client)
    if (id === 'notes') block(definition, fixture.notes)
    if (id === 'payment') block(definition, invoice ? invoice.paymentInstructions : 'PAYMENT DETAILS\nBank transfer · Account 1234 5678\nPayment due within 14 days.', true)
    if (id !== 'items-totals') continue
    const x = LEFT + definition.spacing.insetMm, width = RIGHT - LEFT - definition.spacing.insetMm * 2
    const metrics = tableMetrics(fixture, width, definition, measurer), color = definition.typography.color
    const descriptionX = x + metrics.padding, quantityX = x + metrics.descriptionCell + metrics.padding
    const amountX = x + metrics.descriptionCell + metrics.quantityCell + metrics.padding
    const descriptionWidth = metrics.descriptionCell - metrics.padding * 2
    const amountWidth = width - metrics.descriptionCell - metrics.quantityCell - metrics.padding * 2
    if (descriptionWidth <= 0 || metrics.quantityCell <= metrics.padding * 2 || amountWidth <= 0) {
      document.diagnostics.push({ code: 'INVALID_TABLE_WIDTH', severity: 'error', sourceId: definition.id, message: 'Column widths and padding leave no printable text area.' }); continue
    }
    if (design && metrics.headerAdvance + metrics.minimumRow > BOTTOM - contentTop&&(!free||y+metrics.headerAdvance+metrics.minimumRow>BOTTOM)) {
      document.diagnostics.push({ code: 'UNPRINTABLE_TABLE', severity: 'error', sourceId: definition.id, message: 'A repeated header and minimum row cannot fit on a fresh page.' }); continue
    }
    const cellText = (text: string, left: number, top: number, size: number, sourceId: string, available: number, protectedField = false) => {
      if (design && measurer.width(text, size) > available + 1e-8) document.diagnostics.push({ code: 'CELL_OVERFLOW', severity: 'error', sourceId, pageIndex: page.index, message: 'Table text exceeds its column. Change columns, typography or content explicitly.' })
      textLine(text, left, top, size, sourceId, protectedField, color, metrics.lineHeight)
    }
    const tableHeader = () => {
      addPrimitive({ kind: 'shape', id: `table-header-${page.index}`, sourceId: definition.id, x, y, width, height: metrics.headerHeight, color: metrics.headerFill, decoration: false, layer: 'background' })
      cellText('DESCRIPTION', descriptionX, y + metrics.headerTextTop, metrics.headerSize, 'table-header', descriptionWidth)
      cellText('QTY', quantityX, y + metrics.headerTextTop, metrics.headerSize, 'table-header', metrics.quantityCell - metrics.padding * 2)
      cellText('AMOUNT', amountX, y + metrics.headerTextTop, metrics.headerSize, 'table-header', amountWidth, true)
      y += metrics.headerAdvance
    }
    ensure(metrics.headerAdvance + metrics.minimumRow + 3)
    let tableTop = y
    tableHeader()
    const closeTable = () => { section(definition.id, tableTop, y - tableTop, x, width) }
    for (const item of fixture.items) {
      diagnose(item.description, item.id)
      const lines = measurer.wrap(item.description, descriptionWidth, metrics.bodySize)
      const lh = measurer.lineHeight(metrics.bodySize) * metrics.lineHeight
      const rowHeight = Math.max(metrics.minimumRow, lines.length * lh + metrics.rowExtra)
      // Rows are atomic. Oversized content is visible in diagnostics; it is
      // intentionally not painted off-page or exported as a clipped invoice.
      if (rowHeight > Math.max(BOTTOM-y,BOTTOM - contentTop - metrics.headerAdvance)) {
        document.diagnostics.push({ code: 'OVERSIZED_ROW', severity: 'error', sourceId: item.id, pageIndex: page.index, message: `${item.id}: ${rowHeight.toFixed(1)} mm row exceeds a fresh printable page. Shorten the description. Content retained in fixture; export blocked.` })
        continue
      }
      if (y + rowHeight > BOTTOM + 1e-8) { closeTable(); if(!newPage())break; tableTop = y; tableHeader() }
      for (const [i, line] of lines.entries()) {
        const offset = definition.alignment === 'end' ? descriptionWidth - line.width : definition.alignment === 'center' ? (descriptionWidth - line.width) / 2 : 0
        cellText(line.text, descriptionX + offset, y + metrics.rowTextTop + i * lh, metrics.bodySize, item.id, descriptionWidth)
      }
      cellText(item.quantity, quantityX, y + metrics.rowTextTop, metrics.bodySize, `${item.id}:quantity`, metrics.quantityCell - metrics.padding * 2)
      const amount = invoice?.financial ? formatCurrencyMinor(lineMinor(item).toFixed(0), invoice.financial.currency) : money(lineMinor(item))
      cellText(amount, x + width - metrics.padding - measurer.width(amount, metrics.bodySize), y + metrics.rowTextTop, metrics.bodySize, `${item.id}:amount`, amountWidth, true)
      if (metrics.ruleThickness) addPrimitive({ kind: 'shape', id: `rule-${item.id}`, sourceId: item.id, x, y: y + rowHeight - (metrics.ruleThickness + 0.3), width, height: metrics.ruleThickness, color: metrics.ruleColor, decoration: false, layer: 'background' })
      y += rowHeight
    }
    closeTable()
    const breakdown = invoice?.financial
    const totalSettings=free?design!.layout!.totals:undefined
    const rowWidth=totalSettings?.widthMm??width
    const adjustmentRows = breakdown ? [
      `Subtotal  ${formatCurrencyMinor(breakdown.subtotalMinor, breakdown.currency)}`,
      `Discount  ${formatCurrencyMinor(breakdown.discountMinor, breakdown.currency)}`,
      `${breakdown.taxLabel} (${breakdown.taxRate}%)  ${formatCurrencyMinor(breakdown.taxMinor, breakdown.currency)}`,
    ].flatMap(row=>measurer.wrap(row,rowWidth,metrics.headerSize).map(line=>line.text)) : []
    const adjustmentHeight = adjustmentRows.length * (measurer.lineHeight(metrics.headerSize) * metrics.lineHeight + 2)
    const totalTop = adjustmentHeight + Math.max(10, 3 + measurer.lineHeight(metrics.headerSize) * metrics.lineHeight + 2)
    const totalHeight = Math.max(23, totalTop + measurer.lineHeight(metrics.totalSize) * metrics.lineHeight + 3)
    activeOwner=`${definition.id}:totals`
    if(totalSettings)y+=totalSettings.gapMm
    if(breakdown&&totalHeight+2>BOTTOM-contentTop&&y+totalHeight+2>BOTTOM){document.diagnostics.push({code:'UNPRINTABLE_TOTALS',severity:'error',sourceId:definition.id,message:'The financial breakdown cannot fit its continuation frame. Increase the frame height or reduce typography.'});continue}
    ensure(totalHeight + 2)
    const totalX=x+(totalSettings?.xMm??0),totalWidth=totalSettings?.widthMm??width
    if(totalSettings&&(totalX<0||totalX+totalWidth>PAGE.width))document.diagnostics.push({code:'TOTALS_OVERFLOW',severity:'error',sourceId:definition.id,message:'Totals must fit within the physical page. Move or resize the totals frame.'})
    section(design ? `${definition.id}:totals` : 'totals', y, totalHeight, totalX, totalWidth)
    const totalLabel = `TOTAL DUE · ${breakdown?.currency ?? 'USD'}`, labelWidth = measurer.width(totalLabel, metrics.headerSize)
    const labelAlignment = design?.table.totalLabelAlignment ?? (classic ? undefined : 'end')
    const align=totalSettings?.alignment
    const labelX=totalSettings?.labelOffsetMm!==undefined?totalX+totalSettings.labelOffsetMm:align==='end'?totalX+totalWidth-labelWidth:align==='center'?totalX+(totalWidth-labelWidth)/2:align==='start'?totalX:labelAlignment === 'end' ? x + width - labelWidth : labelAlignment === 'center' ? x + (width - labelWidth) / 2 : labelAlignment === 'start' ? x : quantityX
    const tableLeft=LEFT,tableRight=RIGHT; if(totalSettings){LEFT=totalX;RIGHT=totalX+totalWidth}
    adjustmentRows.forEach((row, index) => {
      textLine(row, totalX, y + 3 + index * (measurer.lineHeight(metrics.headerSize) * metrics.lineHeight + 2), metrics.headerSize, 'totals', true, color, metrics.lineHeight)
    })
    textLine(totalLabel, labelX, y + adjustmentHeight + 3, metrics.headerSize, 'totals', true, color, metrics.lineHeight)
    const total = breakdown ? formatCurrencyMinor(breakdown.totalMinor, breakdown.currency) : money(totalMinor(fixture.items))
    const totalTextWidth=measurer.width(total,metrics.totalSize)
    textLine(total,align==='start'?totalX:align==='center'?totalX+(totalWidth-totalTextWidth)/2:totalX+totalWidth-totalTextWidth, y + totalTop, metrics.totalSize, 'totals', true, color, metrics.lineHeight)
    LEFT=tableLeft;RIGHT=tableRight
    y += totalHeight + definition.spacing.afterMm
  }
  for (const asset of fixture.assets) {
    const message = assetError(asset)
    if (message) document.diagnostics.push({ code: 'INVALID_ASSET', severity: 'error', sourceId: asset.id, message })
  }
  measurer=baseMeasurer
  appendDecorations(fixture, document, measurer)
  if(free)document.structuredOwners=structuredOwners
  for (const p of document.pages) {
    page = p
    if (classic) textLine(`FORMA / ${p.index + 1} OF ${document.pages.length}`, globalLeft, PAGE.height - margins.bottom + 5, 8 * headerScale, 'footer', false, globalStyle && globalStyle.color !== '#252525' ? globalStyle.color : '#62685e', headerLineHeight)
    // Canonical draw order shared by both adapters.
    p.primitives.sort((a, b) => {
      const band = (x: typeof a) => x.decoration ? x.layer === 'background' ? 0 : 2 : 1
      return band(a) - band(b)
    })
  }
  document.diagnostics.push(...analyzeCollisions(document.pages))
  if(free)for(const p of document.pages){
    for(let a=0;a<p.sections.length;a++)for(let b=a+1;b<p.sections.length;b++){
      const first=p.sections[a]!,second=p.sections[b]!
      if(first.sectionId===second.sectionId)continue
      if(first.x<second.x+second.width-0.01&&first.x+first.width>second.x+0.01&&first.y<second.y+second.height-0.01&&first.y+first.height>second.y+0.01)document.diagnostics.push({code:'STRUCTURED_OVERLAP',severity:'critical',sourceId:first.sectionId,pageIndex:p.index,region:first,message:`${first.sectionId} overlaps ${second.sectionId}. Move the frames or explicitly review legibility before export.`})
    }
  }
  if (design) {
    // Exact serialized identity, not a collision-prone short hash. A v2 review
    // binds content + design + measurement identity, not just invoice revision.
    document.exportKey = JSON.stringify({ input: fixture, fontId: measurer.fontId, metrics: measurer.metrics })
    const freeze = (value: unknown): void => {
      if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return
      for (const child of Object.values(value)) freeze(child)
      Object.freeze(value)
    }
    freeze(document)
  }
  return document
}
