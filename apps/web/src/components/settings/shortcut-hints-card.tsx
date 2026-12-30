import { LightbulbIcon } from '@phosphor-icons/react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import { leaderShortcutLabel } from '@/features/shortcuts/catalog'
import { useShortcutHints } from '@/features/shortcuts/use-shortcut-hints'

export function ShortcutHintsCard() {
  const { enabled, setEnabled } = useShortcutHints()

  return (
    <Card id="setting-shortcut-hints">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <LightbulbIcon className="size-4" /> Shortcut hints
        </CardTitle>
        <CardDescription>
          Show the next keys in a panel at the bottom of the screen after you press the leader
          shortcut.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Text>Show shortcut hints</Text>
            <Text variant="caption" tone="muted" className="mt-0.5">
              Works anywhere in Clara, including while typing. Press {leaderShortcutLabel()} to show
              the keys until you run a shortcut or press Escape.
            </Text>
          </div>
          <Switch checked={enabled} onCheckedChange={setEnabled} aria-label="Show shortcut hints" />
        </div>
        <Text variant="caption" tone="muted">
          When preference sync is on, this choice follows you to your other clients.
        </Text>
      </CardContent>
    </Card>
  )
}
