import { KeyboardIcon } from '@phosphor-icons/react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Switch } from '@clara/ui/components/switch'
import { Text } from '@clara/ui/components/typography'
import { useVimNavigation } from '@/features/navigation/use-vim-navigation'

export function NavigationSettingsCard() {
  const { enabled, setEnabled } = useVimNavigation()

  return (
    <Card id="setting-vim-navigation">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <KeyboardIcon className="size-4" /> Sidebar navigation
        </CardTitle>
        <CardDescription>
          Use arrow keys in the focused sidebar to scroll and to open or close details.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Text>Use Vim navigation keys</Text>
            <Text variant="caption" tone="muted" className="mt-0.5">
              Add h/l to close or open details and j/k to scroll up or down. These keys stay
              inactive while you type.
            </Text>
          </div>
          <Switch
            checked={enabled}
            onCheckedChange={setEnabled}
            aria-label="Use Vim navigation keys"
          />
        </div>
        <Text variant="caption" tone="muted">
          When preference sync is on, this choice follows you to your other clients.
        </Text>
      </CardContent>
    </Card>
  )
}
