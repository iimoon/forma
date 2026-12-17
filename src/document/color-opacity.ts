// Six-digit legacy colors retain omitted opacity/identical PDF operators.
// SVG applies per-color alpha and then element opacity; PDF must do the same.
export function paintOpacity(color:string,opacity?:number):number|undefined {
  return color.length===9?parseInt(color.slice(7,9),16)/255*(opacity??1):opacity
}
