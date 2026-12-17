import type { ButtonHTMLAttributes, Ref } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'
const variants = cva('ui-button inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-semibold disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0', {
  variants: { variant: {
    default: 'bg-primary text-primary-foreground shadow-sm hover:bg-[var(--primary-hover)] active:bg-[var(--primary-active)]',
    secondary: 'bg-secondary text-secondary-foreground hover:bg-accent active:bg-accent',
    outline: 'border border-input bg-card text-foreground shadow-sm hover:border-[var(--border-strong)] hover:bg-surface active:bg-muted',
    ghost: 'text-muted-foreground hover:bg-muted hover:text-foreground active:bg-accent',
    link: 'text-foreground underline-offset-4 hover:underline',
  }, size: { default: 'min-h-11 px-4 py-2.5', sm: 'min-h-10 px-3 py-2 text-xs', lg: 'min-h-12 px-6 py-3', icon: 'h-11 w-11' } },
  defaultVariants: { variant: 'default', size: 'default' },
})
export function Button({ className, variant, size, asChild = false, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof variants> & { asChild?: boolean; ref?: Ref<HTMLButtonElement> }) {
  const Component = asChild ? Slot : 'button'
  return <Component className={cn(variants({ variant, size }), className)} {...props} />
}
