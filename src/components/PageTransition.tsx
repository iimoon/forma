import type { ReactNode } from 'react'

export function PageTransition({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`page-transition ${className??''}`} data-page-transition="true">{children}</div>
}
