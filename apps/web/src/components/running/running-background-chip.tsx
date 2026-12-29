import { Badge } from '@clara/ui/components/badge'

/** Marks a call that returned to the model and keeps running on the device. */
export function RunningBackgroundChip() {
  return (
    <Badge
      variant="outline"
      size="micro"
      className="shrink-0"
      title="Keeps running after the agent moved on"
    >
      Background
    </Badge>
  )
}
