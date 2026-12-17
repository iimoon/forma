import { z } from 'zod';
const schema = z.object({ rulers: z.boolean(), margins: z.boolean(), grid: z.boolean(), snapping: z.boolean(), gridMm: z.number().finite().min(1).max(25), guides: z.array(z.object({ id: z.string().max(80), axis: z.enum(['x', 'y']), mm: z.number().finite().min(0).max(297) }).strict().refine(guide => guide.axis !== 'x' || guide.mm <= 210)).max(40) }).strict();
export type ViewSettings = z.infer<typeof schema>;
export const DEFAULT_VIEW_SETTINGS: ViewSettings = { rulers: false, margins: false, grid: false, snapping: true, gridMm: 5, guides: [] };
export function readViewSettings(): ViewSettings { try {
    const value = localStorage.getItem('forma:editor-aids:v1');
    return value ? schema.parse(JSON.parse(value)) : structuredClone(DEFAULT_VIEW_SETTINGS);
}
catch {
    return structuredClone(DEFAULT_VIEW_SETTINGS);
} }
export function writeViewSettings(settings: ViewSettings) { try {
    localStorage.setItem('forma:editor-aids:v1', JSON.stringify(schema.parse(settings)));
}
catch { /* Optional aids never block invoice storage or editing. */ } }
