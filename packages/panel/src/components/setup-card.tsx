import { GearSixIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import type { SetupPreferences, SetupState } from '../lib/onboarding.ts'
import { Notice } from '@clara/ui/patterns/notice'
import { StatusBadge } from '@clara/ui/patterns/status-badge'
import { SectionCard } from '@clara/ui/patterns/section-card'

export function SetupCard({
  setup,
  preferences,
  onOpenSetup,
  onOpenReconfigure,
  onOpenGuide,
}: {
  setup: SetupState
  preferences: SetupPreferences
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
      description="Connection path, guided setup, and the quick tour"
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
            <p className="text-xs text-foreground">
              Connection path: <strong className="font-medium">{pathLabel}</strong>. Reconfigure
              only when you want to change the path or repair a pairing.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button type="button" variant="outline" onClick={onOpenReconfigure}>
                Reconfigure connections
              </Button>
              <Button type="button" variant="outline" onClick={onOpenGuide}>
                Replay setup guide
              </Button>
            </div>
            {preferences.guideSeenAt ? null : (
              <p className="text-muted-foreground text-[10px]">
                The guide has not been viewed yet. Replay it above at any time.
              </p>
            )}
            <Notice>
              Changing the connection path or relay room can require adapters and devices to pair
              again.
            </Notice>
          </>
        ) : (
          <>
            <p className="text-xs text-foreground">
              Setup is incomplete. The hub works, but a harness or client still needs to be paired.
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button type="button" onClick={onOpenSetup}>
                Finish setup
              </Button>
            </div>
            <p className="text-muted-foreground text-[10px]">
              {setup.progress.done} of {setup.progress.total} required steps complete.
            </p>
          </>
        )}
      </div>
    </SectionCard>
  )
}
