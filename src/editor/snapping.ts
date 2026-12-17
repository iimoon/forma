import type { Box, ResolvedPage } from '../document/model'
export type Guide = { axis: 'x' | 'y'; value: number; id: string }
export function targetsForPage(page: ResolvedPage, excludeId: string): Guide[] {
  const targets: Guide[] = [
    { axis: 'x', value: 18, id: 'margin-left' }, { axis: 'x', value: 192, id: 'margin-right' }, { axis: 'x', value: 105, id: 'page-center-x' },
    { axis: 'y', value: 18, id: 'margin-top' }, { axis: 'y', value: 279, id: 'margin-bottom' }, { axis: 'y', value: 148.5, id: 'page-center-y' },
  ]
  const boxes = [...page.sections.map(s => ({ ...s, id: s.sectionId })), ...page.primitives.filter(p => p.kind === 'shape' && p.decoration && p.sourceId !== excludeId)]
  for (const b of boxes) for (const axis of ['x', 'y'] as const) {
    const extent = axis === 'x' ? b.width : b.height
    for (const [index, offset] of [0, extent / 2, extent].entries()) targets.push({ axis, value: b[axis] + offset, id: `${b.id}:${axis}:${index}` })
  }
  return targets
}
export function snap(box: Box, targets: Guide[], pixelsPerMm: number, bypass = false): { box: Box; guides: Guide[] } {
  if (bypass || pixelsPerMm <= 0) return { box, guides: [] }
  const result = { ...box }, guides: Guide[] = []
  for (const axis of ['x', 'y'] as const) {
    const extent = axis === 'x' ? box.width : box.height
    const candidates = targets.filter(t => t.axis === axis).flatMap(t => [0, extent / 2, extent].map((offset, index) => ({ target: t, delta: t.value - box[axis] - offset, index })))
      .filter(c => Math.abs(c.delta) * pixelsPerMm <= 7)
      .sort((a, b) => Math.abs(a.delta) - Math.abs(b.delta) || a.target.id.localeCompare(b.target.id) || a.index - b.index)
    const nearest = candidates[0]
    if (nearest) { result[axis] += nearest.delta; guides.push(nearest.target) }
  }
  return { box: result, guides }
}
