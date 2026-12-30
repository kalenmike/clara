import { GearSixIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { SetupState } from '../lib/onboarding.ts'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { SectionCard } from '@clara/ui/patterns/section-card'
import { Strong, Text } from '@clara/ui/components/typography'

export function SetupCard({
  setup,
  onOpenSetup,
  onOpenReconfigure,
  onOpenGuide,
}: {
  setup: SetupState
  onOpenSetup: () => void
  onOpenReconfigure: () => void
  onOpenGuide: () => void
}) {
  const pathLabel =
    setup.path === 'relay'
      ? 'Remote via relay'
      : setup.path === 'local'
        ? 'Local only'
        : 'Not chosen'

  return (
    <SectionCard
      as="section"
      title="Setup"
      icon={<GearSixIcon className="size-4" aria-hidden="true" />}
      action={
        <StatusBadge tone={setup.requiredDone ? 'success' : 'warning'}>
          {setup.requiredDone ? 'Complete' : `${setup.progress.done}/${setup.progress.total}`}
        </StatusBadge>
      }
    >
      <div className="space-y-1">
        {setup.requiredDone ? (
          <>
            <Text variant="caption">
              Connection path: <Strong className="font-medium">{pathLabel}</Strong>
            </Text>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button type="button" variant="outline" onClick={onOpenReconfigure}>
                Reconfigure
              </Button>
              <Button type="button" variant="outline" onClick={onOpenGuide}>
                How Clara works
              </Button>
            </div>
            <Text variant="caption" tone="muted">
              Changing the path or relay room can require every adapter and device to pair again.
            </Text>
          </>
        ) : (
          <>
            <Text variant="caption">Pair a harness and a client to finish.</Text>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button type="button" onClick={onOpenSetup}>
                Finish setup
              </Button>
            </div>
          </>
        )}
      </div>
    </SectionCard>
  )
}
