import { WarningCircleIcon } from '@phosphor-icons/react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Label } from '@clara/ui/components/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Text } from '@clara/ui/components/typography'
import type { CloseBehavior } from '@/features/desktop/close-warning-settings'
import { useCloseWarning } from '@/features/desktop/use-close-warning'
import { isDesktop } from '@/lib/runtime'

const CHOICES: Array<{ value: CloseBehavior; label: string; description: string }> = [
  {
    value: 'ask',
    label: 'Ask every time',
    description: 'Choose when you close Clara.',
  },
  {
    value: 'end',
    label: 'End all threads',
    description: 'Stop every running thread and background job, then close.',
  },
  {
    value: 'leave',
    label: 'Leave running',
    description: 'Close Clara and let running work continue.',
  },
]

export function CloseWarningCard() {
  const { behavior, setBehavior } = useCloseWarning()
  if (!isDesktop) return null

  return (
    <Card id="setting-close-warning">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <WarningCircleIcon className="size-4" /> Closing with running threads
        </CardTitle>
        <CardDescription>
          Choose what happens to running threads and background jobs when you close Clara.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="close-behavior">When work is running</Label>
          <Select value={behavior} onValueChange={(value) => setBehavior(value as CloseBehavior)}>
            <SelectTrigger
              id="close-behavior"
              className="w-full sm:w-72"
              aria-label="When work is running"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CHOICES.map((choice) => (
                <SelectItem key={choice.value} value={choice.value}>
                  <span className="flex min-w-0 flex-col items-start">
                    <span>{choice.label}</span>
                    <Text as="span" variant="micro" tone="muted">
                      {choice.description}
                    </Text>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Text variant="caption" tone="muted">
          Stored only on this device; not synced to other clients.
        </Text>
      </CardContent>
    </Card>
  )
}
