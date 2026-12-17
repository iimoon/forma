import {z} from 'zod'
export const resourceSchema=z.object({id:z.string().regex(/^[a-f0-9]{64}$/),name:z.string().min(1).max(100),purpose:z.enum(['logo','image','stamp','seal','watermark','signature']),mime:z.enum(['image/png','image/jpeg']),width:z.number().int().min(1).max(4096),height:z.number().int().min(1).max(4096)}).strict()
export type DesignResource=z.infer<typeof resourceSchema>
export const rasterSchema=resourceSchema.extend({schemaVersion:z.literal(1).default(1),dataUrl:z.string().max(2800000).regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/)}).strict()
export type RasterResource=z.infer<typeof rasterSchema>
