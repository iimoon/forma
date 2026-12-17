import { DESIGN_HISTORY_LIMIT, type DesignCommand, type DesignHistoryEntry } from '../domain/template/commands'
import { decorationDefinitionSchema, designSnapshotV2Schema, type DesignSnapshotV2 } from '../domain/template/model'
import { colorSlots } from '../domain/template/color-slots'

export function executeDesignCommand(input: DesignSnapshotV2, command: DesignCommand): DesignSnapshotV2 {
  const design = designSnapshotV2Schema.parse(input)
  switch (command.kind) {
    case 'batch': {
      if(command.commands.length>60||command.commands.some(value=>value.kind==='batch'))throw new RangeError('Use one bounded, flat gesture command.')
      return command.commands.reduce(executeDesignCommand,design)
    }
    case 'set-layout':
      if(command.expected&&JSON.stringify(design.layout)!==JSON.stringify(command.expected))throw new RangeError('The layout changed during the gesture. Nothing was applied.')
      design.layout=command.layout;break
    case 'put-color-token': {
      const palette=design.palette??[],index=palette.findIndex(token=>token.id===command.token.id)
      design.palette=index<0?[...palette,command.token]:palette.map((token,i)=>i===index?command.token:token)
      for(const link of design.colorLinks??[])if(link.tokenId===command.token.id)colorSlots(design).get(link.slot)!.set(command.token.color)
      break
    }
    case 'remove-color-token':
      design.palette=(design.palette??[]).filter(token=>token.id!==command.id)
      design.colorLinks=(design.colorLinks??[]).filter(link=>link.tokenId!==command.id)
      break
    case 'set-color': {
      const slot=colorSlots(design).get(command.slot)
      if(!slot)throw new RangeError('This color property no longer exists.')
      const value=command.value
      const token='tokenId' in value?(design.palette??[]).find(token=>token.id===value.tokenId):undefined
      if('tokenId' in command.value&&!token)throw new RangeError('This palette color no longer exists.')
      const literal='literal' in command.value?command.value.literal:token!.color
      if(literal==='none'&&!slot.transparent)throw new RangeError('Only element fills support no paint.')
      slot.set(literal)
      const links=(design.colorLinks??[]).filter(link=>link.slot!==command.slot)
      if(token)links.push({slot:command.slot,tokenId:token.id})
      if(links.length||design.colorLinks)design.colorLinks=links
      break
    }
    case 'transform-decoration': {
      const current = design.decorations.find(value => value.id === command.expected.id)
      if (!current || current.locked || command.decoration.id !== current.id || JSON.stringify(current) !== JSON.stringify(decorationDefinitionSchema.parse(command.expected))) throw new RangeError('The element changed during the gesture. Nothing was applied.')
      design.decorations[design.decorations.indexOf(current)] = command.decoration
      break
    }
    case 'replace-design': return designSnapshotV2Schema.parse(command.design)
    case 'set-page': design.page = command.page; break
    case 'set-typography': design.typography = command.typography; break
    case 'set-table': design.table = command.table; break
    case 'put-section': {
      const index = design.sections.findIndex(section => section.id === command.section.id)
      if (index < 0) {
        design.sections.push(command.section)
        if(design.layout)design.layout.frames[command.section.id]={anchor:{kind:'page',index:0},xMm:design.page.margins.left,yMm:design.page.margins.top,widthMm:210-design.page.margins.left-design.page.margins.right,continuation:{topMm:design.page.margins.top,bottomMm:297-design.page.margins.bottom}}
      } else design.sections[index] = command.section
      break
    }
    case 'remove-section':
      if(design.layout&&Object.entries(design.layout.frames).some(([id,frame])=>id!==command.id&&frame.anchor.kind==='after'&&frame.anchor.sectionId.replace(/:totals$/,'')===command.id))throw new RangeError('Other frames follow this section. Detach those frames before removing it.')
      design.sections = design.sections.filter(section => section.id !== command.id)
      // Removing a definition also removes explicitly attached objects in this
      // undoable command. Hiding preserves anchors and diagnoses missing output.
      design.decorations = design.decorations.filter(decoration => decoration.anchor.kind !== 'section' || decoration.anchor.sectionId !== command.id)
      if(design.layout){
        delete design.layout.frames[command.id]
      }
      break
    case 'reorder-sections': {
      if (command.ids.length !== design.sections.length || new Set(command.ids).size !== command.ids.length || command.ids.some(id => !design.sections.some(section => section.id === id))) throw new RangeError('Order must contain every section ID exactly once.')
      design.sections = command.ids.map(id => design.sections.find(section => section.id === id)!); break
    }
    case 'put-decoration': {
      const index = design.decorations.findIndex(decoration => decoration.id === command.decoration.id)
      if (index < 0) design.decorations.push(command.decoration); else design.decorations[index] = command.decoration
      break
    }
    case 'remove-decoration': design.decorations = design.decorations.filter(decoration => decoration.id !== command.id); break
  }
  // Removing a section/element/outline removes only its now-absent references.
  if(design.colorLinks)design.colorLinks=design.colorLinks.filter(link=>{
    const slot=colorSlots(design).get(link.slot),token=design.palette?.find(token=>token.id===link.tokenId)
    return slot&&token&&slot.value.toLowerCase()===token.color.toLowerCase()
  })
  if(design.resources&&(command.kind==='remove-decoration'||command.kind==='remove-section'))design.resources=design.resources.filter(resource=>design.decorations.some(element=>element.kind==='image'&&element.resourceId===resource.id))
  return designSnapshotV2Schema.parse(design)
}

export class DesignHistory {
  private past: DesignHistoryEntry[] = []
  private future: DesignHistoryEntry[] = []
  private group?: string
  get canUndo() { return this.past.length > 0 }
  get canRedo() { return this.future.length > 0 }
  apply(current: DesignSnapshotV2, command: DesignCommand, label: string, group?: string): DesignSnapshotV2 {
    const before = designSnapshotV2Schema.parse(current), after = executeDesignCommand(before, command)
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      if (group && this.group === group && this.past.length && JSON.stringify(this.past.at(-1)!.after) === JSON.stringify(before)) this.past[this.past.length - 1] = { ...this.past.at(-1)!, after }
      else this.past = [...this.past.slice(-(DESIGN_HISTORY_LIMIT - 1)), { label, before, after }]
      this.group = group; this.future = []
    }
    return designSnapshotV2Schema.parse(after)
  }
  undo(): DesignSnapshotV2 | undefined {
    this.group = undefined
    const entry = this.past.pop(); if (!entry) return
    this.future.push(entry); return designSnapshotV2Schema.parse(entry.before)
  }
  redo(): DesignSnapshotV2 | undefined {
    this.group = undefined
    const entry = this.future.pop(); if (!entry) return
    this.past.push(entry); return designSnapshotV2Schema.parse(entry.after)
  }
  endGroup() { this.group = undefined }
  clear() { this.past = []; this.future = []; this.group = undefined }
}
