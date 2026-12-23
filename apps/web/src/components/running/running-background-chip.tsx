import { Badge } from '@clara/ui/components/badge'

/** Marks a call that returned to the model and keeps running on the device. */
export function RunningBackgroundChip() {
  return (
    <Badge
      variant="outline"
      className="shrink-0 text-[10px]"
      title="Keeps running after the agent moved on"
    >
      Background
    </Badge>
  )
}
