import { useId } from 'react'
import { CloudRainIcon } from '@phosphor-icons/react'
import { Label } from '@clara/ui/components/label'
import { Switch } from '@clara/ui/components/switch'
import { cn } from '@clara/ui/lib/utils'

export function MatrixRainToggle({
  enabled,
  onEnabledChange,
  className,
}: {
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  className?: string
}) {
  const id = useId()

  return (
    <div
      className={cn(
        'flex items-center gap-2 rounded-full border bg-background/80 px-3 py-1.5 shadow-sm backdrop-blur-sm',
        className
      )}
    >
      <CloudRainIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
      <Label htmlFor={id} className="cursor-pointer text-xs font-normal text-muted-foreground">
        Matrix rain
      </Label>
      <Switch id={id} size="sm" checked={enabled} onCheckedChange={onEnabledChange} />
    </div>
  )
}
