import { config } from 'zod/v4/core'

// Strict deployment CSP already selects Zod's interpreter. Select it explicitly
// before schema construction, avoiding the library's caught eval capability probe.
config({ jitless: true })
