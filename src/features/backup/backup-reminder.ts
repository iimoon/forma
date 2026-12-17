const preference = 'forma:backup-reminder:v1'
const day = 86_400_000
type Reminder = { last?: number; result?: 'saved' | 'download'; snoozedUntil?: number }

function read(): Reminder {
  try {
    const raw = JSON.parse(localStorage.getItem(preference) ?? '{}') as Reminder
    return { last: typeof raw.last === 'number' && Number.isFinite(raw.last) ? raw.last : undefined,
      result: raw.result === 'saved' || raw.result === 'download' ? raw.result : undefined,
      snoozedUntil: typeof raw.snoozedUntil === 'number' && Number.isFinite(raw.snoozedUntil) ? raw.snoozedUntil : undefined }
  } catch { return {} }
}

function status(reminder: Reminder) {
  const now = Date.now()
  return { ...reminder, due: (reminder.snoozedUntil ?? 0) <= now && (!reminder.last || now - reminder.last >= 30 * day) }
}

function write(reminder: Reminder) {
  try { localStorage.setItem(preference, JSON.stringify(reminder)) } catch { /* Settings remain usable for the current session. */ }
  return status(reminder)
}

export function backupReminder() { return status(read()) }
export function recordBackup(result: 'saved' | 'download') { return write({ last: Date.now(), result }) }
export function snoozeBackup() { return write({ ...read(), snoozedUntil: Date.now() + 7 * day }) }
