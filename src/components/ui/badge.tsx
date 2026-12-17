import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'
export function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return <span className={cn('ui-badge inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 font-semibold text-muted-foreground', className)} {...props}/>
}
