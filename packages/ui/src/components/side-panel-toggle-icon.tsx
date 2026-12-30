import { cn } from '../lib/utils'

/**
 * A right-hand panel with an arrow showing which way the next toggle moves it.
 * The 1.125 stroke mirrors Phosphor's `light` weight (12 on a 256 grid).
 */
export function SidePanelToggleIcon({ open, className }: { open: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.125}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-direction={open ? 'right' : 'left'}
      className={cn('size-4 max-md:size-5', className)}
    >
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M15.5 4v16" />
      <path d={open ? 'm8 8.5 3.5 3.5L8 15.5' : 'M11 8.5 7.5 12l3.5 3.5'} />
    </svg>
  )
}
