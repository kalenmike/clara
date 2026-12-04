import { cn } from '@clara/ui/lib/utils'

/**
 * The Clara wordmark. Fraunces is loaded by the web entry through
 * `@fontsource-variable/fraunces`; the serif fallback keeps the header readable
 * while the variable font swaps in.
 */
export function ClaraWordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-display font-semibold leading-none tracking-[-0.01em]', className)}>
      Clara
    </span>
  )
}
