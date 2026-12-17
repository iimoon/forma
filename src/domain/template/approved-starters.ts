import approved from './approved-starters.json' with { type: 'json' }
import { designSnapshotV2Schema } from './model'
import type { ApprovedStarterId } from './starter-catalog'

// Owner-approved renderer-backed designs. Parsing detaches every instance; these
// definitions never replace an existing template, draft or issued snapshot.
export function approvedStarter(kind: ApprovedStarterId, id: string) {
  return designSnapshotV2Schema.parse({ ...approved[kind], id })
}
