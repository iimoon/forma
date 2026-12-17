import { expect,it } from 'vitest'
import { executeDesignCommand,DesignHistory } from '../../editor/design-history'
import { starterDesign,duplicateDesign,applyTemplate } from './snapshots'
import { designSnapshotV2Schema } from './model'
import { parseEditableColor } from '../../features/studio/color-values'
import { validateExportDesign } from './validation'
import { withoutColorMetadata } from './color-slots'
const token={id:'brand',name:'Brand sage',color:'#45678980'}
function linked() {
  let design=executeDesignCommand(starterDesign('editorial','colors'),{kind:'put-color-token',token})
  for(const slot of ['page.background','section:identity:text','decoration:page-accent:fill'])design=executeDesignCommand(design,{kind:'set-color',slot,value:{tokenId:token.id}})
  return design
}
it('updates every linked property atomically, retains unrelated literals and preserves snapshot isolation',()=>{
  const design=linked(),copy=duplicateDesign(design,'copy'),next=executeDesignCommand(design,{kind:'put-color-token',token:{...token,color:'#987654'}})
  expect(next.page.background).toBe('#987654');expect(next.sections[0]!.typography.color).toBe('#987654')
  expect(next.decorations[0]).toMatchObject({fill:'#987654'})
  expect(copy.page.background).toBe(token.color);expect(design.page.background).toBe(token.color)
  expect(next.table.ruleColor).toBe(design.table.ruleColor)
  const applied=applyTemplate({schemaVersion:1,id:'00000000-0000-4000-8000-000000000001',name:'Shared',revision:1,createdAt:'2026-12-03T00:00:00.000Z',updatedAt:'2026-12-03T00:00:00.000Z',design},'invoice')
  applied.palette![0]!.name='Independent';expect(design.palette![0]!.name).toBe(token.name)
})
it('deletes and unlinks without changing appearance, and undo restores token plus all references',()=>{
  const design=linked(),history=new DesignHistory(),deleted=history.apply(design,{kind:'remove-color-token',id:token.id},'Delete')
  expect(deleted.palette).toEqual([]);expect(deleted.colorLinks).toEqual([]);expect(deleted.page.background).toBe(token.color)
  expect(history.undo()).toEqual(design)
  const independent=executeDesignCommand(design,{kind:'set-color',slot:'page.background',value:{literal:'#123456'}})
  expect(independent.colorLinks).toHaveLength(2);expect(independent.palette).toEqual(design.palette)
  expect(executeDesignCommand(independent,{kind:'put-color-token',token:{...token,color:'#ffffff'}}).page.background).toBe('#123456')
})
it('rejects duplicate names/IDs, missing references and inconsistent fallback colors',()=>{
  const design=linked()
  for(const patch of [{palette:[token,token]},{palette:[token,{...token,id:'second',name:'brand SAGE'}]},
    {colorLinks:[{slot:'missing',tokenId:'brand'}]},{colorLinks:[{slot:'page.background',tokenId:'missing'}]},
    {colorLinks:[design.colorLinks![0],design.colorLinks![0]]},{page:{...design.page,background:'#ffffff'}}]) {
    expect(designSnapshotV2Schema.safeParse({...design,...patch}).success).toBe(false)
  }
  expect(()=>executeDesignCommand(design,{kind:'set-color',slot:'page.background',value:{tokenId:'missing'}})).toThrow()
  expect(()=>executeDesignCommand(design,{kind:'set-color',slot:'page.background',value:{literal:'none'}})).toThrow()
})
it('cleans only references removed with their section/outline, and keeps legacy serialization unchanged',()=>{
  const design=linked(),removed=executeDesignCommand(design,{kind:'remove-section',id:'identity'})
  expect(removed.colorLinks?.some(link=>link.slot==='section:identity:text')).toBe(false)
  expect(removed.colorLinks).toHaveLength(2)
  const legacy=starterDesign('forma-classic','legacy')
  expect(designSnapshotV2Schema.parse(legacy)).toEqual(legacy)
  expect(legacy).not.toHaveProperty('palette');expect(legacy).not.toHaveProperty('colorLinks')
})
it('accepts bounded HEX/RGB/HSL and alpha and rejects invalid input without clamping channels',()=>{
  expect(parseEditableColor('#abcdef80','HEX')).toBe('#abcdef80')
  expect(parseEditableColor('rgb(255, 0, 0)','RGB')).toBe('#ff0000')
  expect(parseEditableColor('hsl(120, 100%, 50%)','HSL')).toBe('#00ff00')
  for(const [value,format] of [['rgb(256,0,0)','RGB'],['hsl(360,101%,50%)','HSL'],['#aabbgg','HEX'],['red','HEX'],['rgba(1,2,3,2)','RGB']] as const)expect(parseEditableColor(value,format)).toBeNull()
})
it('retains printable-section and hidden-content safeguards for fully transparent section colors',()=>{
  let design=starterDesign('editorial','transparent')
  design=executeDesignCommand(design,{kind:'set-color',slot:'section:identity:text',value:{literal:'#12345600'}})
  expect(validateExportDesign(design,{notes:'',paymentInstructions:''}).ok).toBe(false)
  design=executeDesignCommand(starterDesign('editorial','notes'),{kind:'set-color',slot:'section:notes:text',value:{literal:'#12345600'}})
  expect(validateExportDesign(design,{notes:'Private note',paymentInstructions:''}).issues).toContainEqual(expect.objectContaining({code:'HIDDEN_CONTENT',requiresAcknowledgement:true}))
})
it('ignores color names/links for preview scheduling while retaining actual paint changes',()=>{
  const design=linked(),renamed=executeDesignCommand(design,{kind:'put-color-token',token:{...token,name:'Renamed'}})
  expect(withoutColorMetadata(design)).toEqual(withoutColorMetadata(renamed))
  const changed=executeDesignCommand(design,{kind:'put-color-token',token:{...token,color:'#ffffff'}})
  expect(withoutColorMetadata(design)).not.toEqual(withoutColorMetadata(changed))
})
