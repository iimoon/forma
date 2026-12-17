import fontkit from '@pdf-lib/fontkit'
import { PT_PER_MM } from './model'

export interface FontMetrics { unitsPerEm: number; ascent: number; descent: number; lineGap: number }
export interface GlyphDiagnostic { character: string; codePoint: string; reason: 'missing-glyph' | 'unsupported-shaping' }
export interface MeasuredLine { text: string; width: number }
export interface TextMeasurer {
  readonly faces?:ReadonlyMap<string,TextMeasurer>
  readonly fontId: string
  readonly metrics: FontMetrics
  width(text: string, fontSize: number): number
  lineHeight(fontSize: number): number
  ascent(fontSize: number): number
  diagnostics(text: string): GlyphDiagnostic[]
  wrap(text: string, maxWidth: number, fontSize: number): MeasuredLine[]
}

export function createTextMeasurer(bytes: Uint8Array,fontId='noto-sans-latin-regular'): TextMeasurer {
  const font = fontkit.create(bytes)
  const scale = (size: number) => size / PT_PER_MM / font.unitsPerEm
  // Exact-result, per-font bounded cache. Repeated invoice labels/words/amounts
  // need not run fontkit shaping again. This changes no wrapping or arithmetic.
  const widths=new Map<string,number>()
  const width = (text: string, size: number) => {
    const key=`${size}:${text}`,cacheable=text.length<=1024&&Number.isFinite(size)
    if(cacheable&&widths.has(key))return widths.get(key)!
    const run = font.layout(text, { liga: false, clig: false, kern: false })
    const value=run.positions.reduce((sum, position) => sum + position.xAdvance, 0) * scale(size)
    if(cacheable){if(widths.size>=2048)widths.delete(widths.keys().next().value!);widths.set(key,value)}
    return value
  }
  const measurer: TextMeasurer = {
    fontId,
    metrics: { unitsPerEm: font.unitsPerEm, ascent: font.ascent, descent: font.descent, lineGap: font.lineGap },
    width,
    lineHeight: size => (font.ascent - font.descent + font.lineGap) * scale(size),
    ascent: size => font.ascent * scale(size),
    diagnostics(text) {
      const unique = [...new Set(Array.from(text.replace(/[\n\r\t]/g, '')))]
      return unique.flatMap<GlyphDiagnostic>(character => {
        const cp = character.codePointAt(0)!
        const codePoint = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
        if (!font.hasGlyphForCodePoint(cp)) return [{ character, codePoint, reason: 'missing-glyph' as const }]
        // This spike deliberately supports Latin/simple horizontal text only.
        if (/[\p{Mark}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Devanagari}]/u.test(character)) return [{ character, codePoint, reason: 'unsupported-shaping' as const }]
        return []
      })
    },
    wrap(text, maxWidth, fontSize) {
      if (!(maxWidth > 0) || !Number.isFinite(maxWidth)) throw new Error('Text width must be positive and finite')
      const lines: MeasuredLine[] = []
      // Explicit newlines preserved. Greedy word wrapping with deterministic
      // code-point splitting for unbroken tokens; no browser measurement.
      for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
        let line = ''
        const flush = () => { lines.push({ text: line, width: width(line, fontSize) }); line = '' }
        for (const token of paragraph.split(/(\s+)/u).filter(Boolean)) {
          const candidate = line + token
          if (width(candidate, fontSize) <= maxWidth + 1e-8) { line = candidate; continue }
          if (line.trim()) { line = line.trimEnd(); flush() }
          if (!token.trim()) continue
          for (const character of Array.from(token)) {
            if (line && width(line + character, fontSize) > maxWidth + 1e-8) flush()
            line += character
          }
        }
        line = line.trimEnd(); flush()
      }
      return lines
    },
  }
  return measurer
}
