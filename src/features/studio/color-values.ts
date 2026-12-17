import { colord } from 'colord'
export type ColorFormat='HEX'|'RGB'|'HSL'
export function parseEditableColor(raw:string,format:ColorFormat):string|null {
  const value=raw.trim(),numbers=value.match(/[-+]?\d*\.?\d+/g)?.map(Number)??[]
  if(format==='HEX'&&!/^#[\da-f]{6}([\da-f]{2})?$/i.test(value))return null
  if(format==='RGB'&&(!/^rgba?\(/i.test(value)||value.includes('%')||numbers.length<3||numbers.length>4||numbers.slice(0,3).some(n=>n<0||n>255)||(numbers[3]!==undefined&&(numbers[3]<0||numbers[3]>1))))return null
  if(format==='HSL'&&(!/^hsla?\(/i.test(value)||numbers.length<3||numbers.length>4||numbers[0]!<0||numbers[0]!>360||numbers.slice(1,3).some(n=>n<0||n>100)||(numbers[3]!==undefined&&(numbers[3]<0||numbers[3]>1))))return null
  const parsed=colord(value)
  return parsed.isValid()?parsed.toHex():null
}
export function formatColor(value:string,format:ColorFormat) {
  const color=colord(value)
  return format==='RGB'?color.toRgbString():format==='HSL'?color.toHslString():color.toHex()
}
const RECENTS='forma.recent-colors.v1'
export function recentColors():string[] {
  try{const values:unknown=JSON.parse(localStorage.getItem(RECENTS)??'[]');return Array.isArray(values)?[...new Set(values.filter((value):value is string=>typeof value==='string'&&/^#[\da-f]{6}([\da-f]{2})?$/i.test(value)))].slice(0,12):[]}catch{return []}
}
export function rememberColor(value:string) {
  const values=[value,...recentColors().filter(color=>color!==value)].slice(0,12)
  try{localStorage.setItem(RECENTS,JSON.stringify(values))}catch{/* Optional preference never blocks invoice persistence. */}
  return values
}
