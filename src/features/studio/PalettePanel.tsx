import { useState } from 'react'
import { Button } from '../../components/ui/button'
import type { DesignSnapshotV2 } from '../../domain/template/model'
import type { DesignCommand } from '../../domain/template/commands'
import { ColorField } from './ColorField'
type Props = { design: DesignSnapshotV2; command: (command: DesignCommand, label: string, group?: string) => boolean; pending: (label: string, value: boolean) => void; endGroup: () => void; disabled: boolean; busy: boolean }
export function PalettePanel(props: Props) {
  const { design, command, disabled, busy } = props
  const add = () => {
    let index = 1; while (design.palette?.some(token => token.name.toLowerCase() === `color ${index}`)) index++
    command({ kind: 'put-color-token', token: { id: crypto.randomUUID(), name: `Color ${index}`, color: '#a4aa9b' } }, 'Add design color')
  }
  return <div className="design-palette"><p className="studio-hint">Named colors belong to this design. Linked styles update together; other invoices and templates keep their independent copies.</p>
    {(design.palette ?? []).map(token => <PaletteRow key={token.id} {...props} token={token} />)}
    {!design.palette?.length && <p>No named colors yet. Add a color, then link it from any styling control.</p>}
    <Button variant="outline" disabled={disabled || busy || (design.palette?.length ?? 0) >= 32} onClick={add}>Add design color</Button>
    <p className="studio-hint">Deleting a named color unlinks its uses and preserves their current appearance. Undo restores the color and links.</p>
  </div>
}
function PaletteRow({ token, design, command, pending, endGroup, disabled, busy }: Props & { token: NonNullable<DesignSnapshotV2['palette']>[number] }) {
  const [renaming, setRenaming] = useState(false), [name, setName] = useState(token.name), [error, setError] = useState('')
  const uses = design.colorLinks?.filter(link => link.tokenId === token.id).length ?? 0
  const cancel = () => { setRenaming(false); setName(token.name); setError(''); pending(`name:${token.id}`, false) }
  return <section className="palette-row" aria-label={`Palette color ${token.name}`}>
    <h3>{token.name}</h3><p className="studio-hint">{uses} linked {uses === 1 ? 'property' : 'properties'}</p>
    {renaming && <><label className="studio-field">Color name<input value={name} maxLength={50} autoFocus autoComplete="off" onChange={event => setName(event.target.value)} /></label>
      {error && <p role="alert" className="field-error">{error}</p>}
      <div className="action-row"><Button variant="outline" onClick={cancel}>Cancel name</Button><Button disabled={disabled} onClick={() => {
        if (!name.trim() || design.palette?.some(value => value.id !== token.id && value.name.toLowerCase() === name.trim().toLowerCase())) { setError('Use a unique color name.'); return }
        if (command({ kind: 'put-color-token', token: { ...token, name: name.trim() } }, 'Rename design color')) cancel()
      }}>Save name</Button></div></>}
    <ColorField label={`${token.name} color`} value={token.color} disabled={disabled} busy={busy} pending={pending} endGroup={endGroup} onChange={color => command({ kind: 'put-color-token', token: { ...token, color } }, 'Edit design color', `token:${token.id}`)} />
    <div className="action-row"><Button variant="ghost" disabled={disabled || busy || renaming} onClick={() => { setName(token.name); setRenaming(true); pending(`name:${token.id}`, true) }} aria-label={`Rename ${token.name}`}>Rename</Button><Button variant="ghost" disabled={disabled || busy || renaming} onClick={() => command({ kind: 'remove-color-token', id: token.id }, 'Delete design color')} aria-label={`Delete ${token.name}`}>Delete</Button></div>
  </section>
}
