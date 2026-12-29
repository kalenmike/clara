import { CircleNotchIcon, WarningCircleIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import { Card } from '@clara/ui/components/card'
import { Heading, Text } from '@clara/ui/components/typography'
import { PANEL_UNAVAILABLE_MESSAGE } from '../lib/panel-errors.ts'

export function PanelUnavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="panel-auth flex min-h-screen items-center justify-center bg-background px-4">
      <Card asChild>
        <main className="w-full max-w-md p-6 text-center">
          <WarningCircleIcon className="mx-auto size-6 text-amber-500" aria-hidden="true" />
          <Heading level={1} className="mt-3 text-sm leading-normal">
            {PANEL_UNAVAILABLE_MESSAGE}
          </Heading>
          <Text size="xs" tone="muted" className="mt-1">
            The hub is running, but its panel service is not. Start or enable the panel service,
            then try again.
          </Text>
          <Button type="button" variant="outline" onClick={onRetry} className="mt-4">
            <CircleNotchIcon className="size-3.5" aria-hidden="true" />
            Try again
          </Button>
        </main>
      </Card>
    </div>
  )
}
