import type { ClaraThreadModeKind } from '@clara/api-contract'
import { ClockCounterClockwiseIcon, SparkleIcon } from '@phosphor-icons/react'
import { ThreadModeIcon } from '@/components/threads/thread-mode-icon'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import { Label } from '@clara/ui/components/label'
import { Text } from '@clara/ui/components/typography'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { useDefaultMode } from '@/features/agents/use-default-mode'
import type { DefaultModeChoice } from '@/features/agents/default-mode'

const CHOICES: Array<{
  value: DefaultModeChoice
  label: string
  description: string
  icon?: typeof SparkleIcon
  modeKind?: ClaraThreadModeKind
}> = [
  {
    value: 'last',
    label: 'Last used',
    description: "Follow each harness's last used mode.",
    icon: ClockCounterClockwiseIcon,
  },
  {
    value: 'plan',
    label: 'Plan',
    description: 'Start in Plan where the harness supports it.',
    modeKind: 'plan',
  },
  {
    value: 'act',
    label: 'Act',
    description: 'Start with write access.',
    modeKind: 'act',
  },
  {
    value: 'default',
    label: 'Default',
    description: 'Let the adapter and harness choose.',
    icon: SparkleIcon,
  },
]

export function ModeCard() {
  const { settings, update } = useDefaultMode()
  const selected = CHOICES.find((choice) => choice.value === settings.choice) ?? CHOICES[0]

  return (
    <Card id="setting-default-mode">
      <CardHeader>
        <CardTitle variant="body" className="flex items-center gap-2">
          <ThreadModeIcon kind="plan" className="size-4" /> Default mode
        </CardTitle>
        <CardDescription>
          Choose how a new thread starts. Existing threads keep their mode. Plan is used only where
          the harness supports it.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="default-mode">New threads</Label>
          <Select
            value={settings.choice}
            onValueChange={(value) => update(value as DefaultModeChoice)}
          >
            <SelectTrigger id="default-mode" className="w-full sm:w-72" aria-label="Default mode">
              <SelectValue placeholder="Select a mode" />
            </SelectTrigger>
            <SelectContent>
              {CHOICES.map((choice) => {
                const Icon = choice.icon
                return (
                  <SelectItem key={choice.value} value={choice.value}>
                    {choice.modeKind ? (
                      <ThreadModeIcon
                        kind={choice.modeKind}
                        className="size-3.5 text-muted-foreground"
                      />
                    ) : Icon ? (
                      <Icon className="size-3.5 text-muted-foreground" />
                    ) : null}
                    <span className="flex min-w-0 flex-col items-start">
                      <span>{choice.label}</span>
                      <Text as="span" variant="micro" tone="muted">
                        {choice.description}
                      </Text>
                    </span>
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
        </div>
        <Text variant="caption" tone="muted">
          {selected.description} “Last used” resolves per harness; when that mode is gone, the
          thread falls back to Plan, then Act if Plan is unavailable.
        </Text>
      </CardContent>
    </Card>
  )
}
