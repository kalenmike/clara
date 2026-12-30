import { LightningIcon } from '@phosphor-icons/react'
import { Badge } from '@clara/ui/components/badge'
import { useYoloSettings } from '@/features/settings/use-yolo'

/** A standing reminder that the hub approves everything without asking. */
export function YoloBadge() {
  const { data } = useYoloSettings()
  if (!data?.enabled) return null
  return (
    <Badge
      variant="destructive"
      size="micro"
      title="Every permission request is approved. Turn this off in Settings, Preferences."
    >
      <LightningIcon aria-hidden="true" /> YOLO
    </Badge>
  )
}
