import { useEffect, useState } from 'react'

const key = 'forma.sidebar.collapsed'
function readPreference() {
  try { return localStorage.getItem(key) === 'true' } catch { return false }
}

// UI preference only. Storage restrictions never affect invoice persistence.
export function useSidebarPreference() {
  const [collapsed, setCollapsed] = useState(readPreference)
  useEffect(() => {
    const changed = (event: StorageEvent) => { if (event.key === key || event.key === null) setCollapsed(readPreference()) }
    window.addEventListener('storage', changed)
    return () => window.removeEventListener('storage', changed)
  }, [])
  const update = (value: boolean) => {
    setCollapsed(value)
    try { localStorage.setItem(key, String(value)) } catch { /* Keep the control usable for this session. */ }
  }
  return { collapsed, setCollapsed: update }
}
