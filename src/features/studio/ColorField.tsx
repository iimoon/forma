import * as Dialog from '@radix-ui/react-dialog'
import { useMobileEditor } from './mobile-editor'
import { usePortalTarget } from '../../components/ui/use-portal-target'
import { useEffect, useId, useRef, useState } from 'react'
import { HexAlphaColorPicker } from 'react-colorful'
import { colord } from 'colord'
import { Pipette, X } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { formatColor, parseEditableColor, recentColors, rememberColor, type ColorFormat } from './color-values'
type Props = { label: string; value: string; onChange: (color: string) => boolean | void; pending: (label: string, value: boolean) => void; endGroup: () => void; disabled?: boolean; transparent?: boolean; busy?: boolean }
export function ColorField({ label, value, onChange, pending, endGroup, disabled = false, transparent = false, busy = false }: Props) {
  const id = useId(), trigger = useRef<HTMLButtonElement>(null)
  const [raw, setRaw] = useState<{ source: string; value: string } | null>(null), [invalid, setInvalid] = useState(false), [open, setOpen] = useState(false)
  const blocked = disabled || (busy && !open && !invalid)
  const commit = (next: string) => { if (disabled) return false; const accepted = onChange(next) !== false; if (accepted) { if (next !== 'none') rememberColor(next); setRaw(null); setInvalid(false) } return accepted }
  const close = () => {
    setOpen(false); setRaw(null); setInvalid(false); pending(label, false); endGroup(); requestAnimationFrame(() => {
      if (trigger.current && !trigger.current.disabled) trigger.current.focus({ preventScroll: true })
      else trigger.current?.closest('.design-inspector')?.querySelector<HTMLButtonElement>('.studio-selection button:not(:disabled)')?.focus({ preventScroll: true })
    })
  }
  return <div className="color-field">
    <label htmlFor={id}>{label}</label><div className="color-field-line">
      <button type="button" ref={trigger} className="color-swatch" disabled={blocked} aria-label={`Choose ${label.toLowerCase()}`} aria-expanded={open} aria-controls={`${id}-picker`} onClick={() => { if (open) close(); else { endGroup(); setOpen(true); pending(label, true) } }}><span style={{ background: value === 'none' ? 'transparent' : value }} /></button>
      <input id={id} value={raw?.source === value ? raw.value : value} disabled={blocked || value === 'none' || open} aria-invalid={invalid} aria-describedby={invalid ? `${id}-error` : undefined} spellCheck={false} autoComplete="off" onBlur={endGroup} onChange={event => {
        const next = event.target.value; setRaw({ source: value, value: next }); const color = parseEditableColor(next, 'HEX'), accepted = !!color && commit(color)
        setInvalid(!accepted); pending(label, !accepted)
      }} />
    </div>
    {invalid && <p id={`${id}-error`} className="field-error">Use six or eight HEX digits, or choose a color visually.</p>}
    {open && <ColorEditor key={value} id={`${id}-picker`} label={label} value={value} disabled={disabled} transparent={transparent} cancel={close} apply={next => { if (commit(next)) { pending(label, false); close() } }} />}
  </div>
}
function ColorEditor({ id, label, value, disabled, transparent, cancel, apply }: { id: string; label: string; value: string; disabled: boolean; transparent: boolean; cancel: () => void; apply: (value: string) => void }) {
  const mobile = useMobileEditor(), portalTarget = usePortalTarget(), heading = useRef<HTMLHeadingElement>(null)
  const [color, setColor] = useState(value === 'none' ? '#a4aa9b' : value), [format, setFormat] = useState<ColorFormat>('HEX'), [raw, setRaw] = useState(formatColor(value === 'none' ? '#a4aa9b' : value, 'HEX')), [error, setError] = useState(''), [none, setNone] = useState(value === 'none')
  const [recents] = useState(recentColors), abort = useRef<AbortController | null>(null), root = useRef<HTMLDivElement>(null)
  // WebKit does not focus a button on pointer click. Place focus inside this
  // inline picker so Escape reaches its handler in every supported engine.
  useEffect(() => { if (mobile) return; const frame = requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('[role=slider]')?.focus({ preventScroll: true })); return () => cancelAnimationFrame(frame) }, [mobile])
  const [opacityRaw, setOpacityRaw] = useState(String(Math.round(colord(value === 'none' ? '#a4aa9b' : value).alpha() * 100)))
  useEffect(() => () => abort.current?.abort(), [])
  const update = (value: string) => { setColor(colord(value).toHex()); setOpacityRaw(String(Math.round(colord(value).alpha() * 100))); setRaw(formatColor(value, format)); setError(''); setNone(false) }
  const pickScreen = async () => {
    type Picker = { open: (options: { signal: AbortSignal }) => Promise<{ sRGBHex: string }> }
    const EyeDropper = (window as Window & { EyeDropper?: new () => Picker }).EyeDropper
    if (!EyeDropper) return
    abort.current?.abort(); const controller = new AbortController(); abort.current = controller
    try { const result = await new EyeDropper().open({ signal: controller.signal }); if (!controller.signal.aborted) update(result.sRGBHex) } catch (error) { if (!controller.signal.aborted && !(error instanceof DOMException && error.name === 'AbortError')) setError('Screen color could not be read. Use the picker or a color value.') }
  }
  const editor = <div ref={root} id={id} className="color-editor" role="group" aria-label={`${label} picker`} onKeyDown={event => { if (!mobile && event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); cancel() } }}>
    {mobile && <header className="color-editor-heading"><Dialog.Title ref={heading} tabIndex={-1}>{label}</Dialog.Title><button type="button" aria-label="Close color picker" onClick={cancel}><X size={18} aria-hidden="true" /></button><Dialog.Description className="sr-only">Choose a color. Apply once to save your choice, or cancel to keep the original.</Dialog.Description></header>}
    <div className="color-editor-scroll">
      {mobile && <p className="studio-hint">Drag inside the picker to choose a color. Swipe beside it to scroll.</p>}
      <div inert={disabled} className="color-visual"><HexAlphaColorPicker color={color} onChange={update} /></div>
      <div className="color-editor-tools"><label>Format<select disabled={disabled} value={format} onChange={event => { const next = event.target.value as ColorFormat; setFormat(next); setRaw(formatColor(color, next)); setError('') }}><option>HEX</option><option>RGB</option><option>HSL</option></select></label>
        {'EyeDropper' in window && <Button variant="ghost" size="icon" aria-label="Pick a screen color" disabled={disabled} onClick={() => void pickScreen()}><Pipette size={16} aria-hidden="true" /></Button>}
      </div>
      <label className="studio-field">{label} {format}<input disabled={disabled} value={raw} spellCheck={false} autoComplete="off" aria-invalid={!!error} aria-describedby={error ? `${id}-error` : undefined} onChange={event => { setRaw(event.target.value); const next = parseEditableColor(event.target.value, format); if (next) { setColor(next); setOpacityRaw(String(Math.round(colord(next).alpha() * 100))); setNone(false); setError('') } else setError(`Enter a valid ${format} value with supported channel ranges.`) }} /></label>
      <label className="studio-field">Color opacity (%)<input disabled={disabled} type="number" min={0} max={100} step={1} value={opacityRaw} onChange={event => { const next = event.target.valueAsNumber; setOpacityRaw(event.target.value); if (Number.isInteger(next) && next >= 0 && next <= 100) update(colord(color).alpha(next / 100).toHex()); else setError('Use a whole opacity percentage from 0 to 100.') }} /></label>
      {transparent && <label className="studio-check"><input type="checkbox" disabled={disabled} checked={none} onChange={event => setNone(event.target.checked)} />Transparent fill (no paint)</label>}
      {!!recents.length && <div className="color-recents" role="group" aria-label="Recent colors">{recents.map(recent => <button type="button" key={recent} className="color-swatch" aria-label={`Use recent ${recent}`} disabled={disabled} onClick={() => update(recent)}><span style={{ background: recent }} /></button>)}</div>}
      {error && <p id={`${id}-error`} role="alert" className="field-error">{error}</p>}
      <p className="studio-hint">Applied once. Slider movement does not change the document.</p>
    </div>
    <div className="action-row color-editor-actions"><Button variant="outline" onClick={cancel}>Cancel color</Button><Button disabled={disabled || !!error} onClick={() => apply(none ? 'none' : color)}>Apply color</Button></div>
  </div>
  if (!mobile) return editor
  return <Dialog.Root open onOpenChange={next => { if (!next) cancel() }}><Dialog.Portal container={portalTarget}><Dialog.Overlay className="color-editor-overlay" /><Dialog.Content className="color-editor-sheet" onOpenAutoFocus={event => { event.preventDefault(); heading.current?.focus({ preventScroll: true }) }} onCloseAutoFocus={event => event.preventDefault()} onPointerDownOutside={event => event.preventDefault()} onEscapeKeyDown={event => { event.preventDefault(); cancel() }}>{editor}</Dialog.Content></Dialog.Portal></Dialog.Root>
}
