import { WarningCircleIcon } from '@phosphor-icons/react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import { useCloseWarning } from '@/features/desktop/use-close-warning'
import { isDesktop } from '@/lib/runtime'

export function CloseWarningCard() {
  const { enabled, setEnabled } = useCloseWarning()
  if (!isDesktop) return null

  return (
    <Card id="setting-close-warning">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <WarningCircleIcon className="size-4" /> Ask before closing with running threads
        </CardTitle>
        <CardDescription>
          When you close Clara, show threads that are still running and let you end them first.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Text>Warn about running threads when closing</Text>
            <Text variant="caption" tone="muted" className="mt-0.5">
              Stored only on this device; not synced to other clients.
            </Text>
          </div>
          <Switch
            checked={enabled}
            onCheckedChange={setEnabled}
            aria-label="Ask before closing with running threads"
          />
        </div>
      </CardContent>
    </Card>
  )
}
