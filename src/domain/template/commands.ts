import type { DecorationDefinition, DesignSnapshotV2, SectionDefinition } from './model'

// Contracts only. 3C provides the reducer/history; 3D provides gesture producers.
// Commands carry design values, never repository revision numbers or DOM state.
export type DesignCommand =
  | Readonly<{kind:'batch';commands:readonly DesignCommand[]}>
  | Readonly<{kind:'set-layout';layout:NonNullable<DesignSnapshotV2['layout']>;expected?:NonNullable<DesignSnapshotV2['layout']>}>
  | Readonly<{kind:'put-color-token';token:{id:string;name:string;color:string}}>
  | Readonly<{kind:'remove-color-token';id:string}>
  | Readonly<{kind:'set-color';slot:string;value:{literal:string}|{tokenId:string}}>
  | Readonly<{ kind: 'replace-design'; design: DesignSnapshotV2 }>
  | Readonly<{ kind: 'set-page'; page: DesignSnapshotV2['page'] }>
  | Readonly<{ kind: 'set-typography'; typography: DesignSnapshotV2['typography'] }>
  | Readonly<{ kind: 'set-table'; table: DesignSnapshotV2['table'] }>
  | Readonly<{ kind: 'put-section'; section: SectionDefinition }>
  | Readonly<{ kind: 'remove-section'; id: string }>
  | Readonly<{ kind: 'reorder-sections'; ids: readonly string[] }>
  | Readonly<{ kind: 'put-decoration'; decoration: DecorationDefinition }>
  | Readonly<{ kind:'transform-decoration'; expected:DecorationDefinition; decoration:DecorationDefinition }>
  | Readonly<{ kind: 'remove-decoration'; id: string }>
export type DesignHistoryEntry = Readonly<{
  label: string; before: DesignSnapshotV2; after: DesignSnapshotV2
}>
// One drag/resize or template application = one command/history entry. Cancelled
// gestures create none. Undo restores values through a NEW normal save, never an
// old persistence revision; conflict/reload clears history before new commands.
export const DESIGN_HISTORY_LIMIT = 30
