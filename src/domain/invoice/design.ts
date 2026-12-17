import { z } from 'zod'

// Versioned, immutable built-in settings; no editable templates in Milestone 2.
export const designSnapshotSchema = z.object({
  schemaVersion: z.literal(1), id: z.literal('forma-classic'), version: z.literal(1),
  pageSize: z.literal('A4'), widthMm: z.literal(210), heightMm: z.literal(297), marginMm: z.literal(18),
  fontId: z.literal('noto-sans-latin-regular'),
  sectionOrder: z.tuple([z.literal('client'), z.literal('items'), z.literal('notes'), z.literal('payment')]).readonly(),
}).strict().readonly()

export type DesignSnapshot = z.infer<typeof designSnapshotSchema>
export const BUILT_IN_DESIGN: DesignSnapshot = designSnapshotSchema.parse({
  schemaVersion: 1, id: 'forma-classic', version: 1, pageSize: 'A4',
  widthMm: 210, heightMm: 297, marginMm: 18, fontId: 'noto-sans-latin-regular',
  sectionOrder: ['client', 'items', 'notes', 'payment'],
})
