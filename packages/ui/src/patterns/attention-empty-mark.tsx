import { cn } from '../lib/utils'

/** A muted dotted tray marks an empty Attention section; other empty sections stay blank. */
export function AttentionEmptyMark({
  label = 'Nothing to review',
  className,
}: {
  label?: string
  className?: string
}) {
  return (
    <div
      className={cn('flex items-center justify-center py-6 text-muted-foreground/40', className)}
    >
      <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className="size-10">
        <path
          d="M8 9h4l2 4h4l2-4h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2Z"
          stroke="currentColor"
          strokeWidth={1}
          strokeDasharray="1.5 3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="sr-only">{label}</span>
    </div>
  )
}
