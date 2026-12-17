// Shared SVG/PDF path geometry. Arguments may be mm or points, consistently.
export function roundedRectanglePath(width:number, height:number, radius:number) {
  return `M ${radius} 0 H ${width-radius} Q ${width} 0 ${width} ${radius} V ${height-radius} Q ${width} ${height} ${width-radius} ${height} H ${radius} Q 0 ${height} 0 ${height-radius} V ${radius} Q 0 0 ${radius} 0 Z`
}
