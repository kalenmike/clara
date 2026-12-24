import { WindIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { cn } from '@clara/ui/lib/utils'

/** The gap Phosphor leaves beside a slash, cut along the slash itself. */
const SLASH_GAP = 'linear-gradient(47.7deg, black 48%, transparent 48% 56%, black 56%)'

/** Phosphor has no slashed wind, so draw its usual slash over the icon. */
function WindSlashIcon({ className }: { className?: string }) {
  return (
    <span className={cn('relative', className)} aria-hidden="true">
      <WindIcon className="size-full" style={{ maskImage: SLASH_GAP }} />
      <svg viewBox="0 0 256 256" className="absolute inset-0 size-full">
        <path d="M48 40 208 216" stroke="currentColor" strokeWidth="16" strokeLinecap="round" />
      </svg>
    </span>
  )
}

export function MatrixRainToggle({
  enabled,
  onEnabledChange,
  className,
}: {
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  className?: string
}) {
  const Icon = enabled ? WindIcon : WindSlashIcon

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Background animation"
          aria-pressed={enabled}
          onClick={() => onEnabledChange(!enabled)}
          className={cn('text-muted-foreground max-md:size-11', className)}
        >
          <Icon className="size-4 max-md:size-5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="left">
        {enabled ? 'Turn animation off' : 'Turn animation on'}
      </TooltipContent>
    </Tooltip>
  )
}
