import type { ElementClipboard } from './selection-commands';
// Session-local visual clipboard. No customer data upload or automatic storage;
// explicit native Copy/Paste events can additionally carry the validated payload.
let value: ElementClipboard | null = null;
export function readLocalClipboard() { return value ? structuredClone(value) : null; }
export function writeLocalClipboard(next: ElementClipboard) { value = structuredClone(next); return readLocalClipboard(); }
