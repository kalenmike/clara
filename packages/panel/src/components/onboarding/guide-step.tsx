import { Button } from '@clara/ui/components/button'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import type { PanelSnapshot } from '@clara/shared-types'
import type { SetupState } from '../../lib/onboarding.ts'
import {
  DescriptionDetails,
  DescriptionList,
  DescriptionTerm,
  Heading,
  TextLink,
} from '@clara/ui/components/typography'

const CONCEPTS = [
  ['Hub', 'The service on this machine. It stores pairings and routes requests to adapters.'],
  ['Harness', 'The coding agent that runs threads, such as OpenCode or Claude Code.'],
  ['Adapter', 'Runs beside each harness, holds its credentials, and connects out to the hub.'],
  ['Client', 'A browser or phone paired to the hub. Each has its own key you can revoke.'],
  [
    'Relay',
    'Optional. Connects clients and adapters on other networks; it sees only encrypted data.',
  ],
] as const

export function GuideStep({
  snapshot,
  setup,
  showHeading,
}: {
  snapshot: PanelSnapshot
  setup: SetupState
  /** False when the dialog title already says this. */
  showHeading: boolean
}) {
  const webUrl = snapshot.config.pairingBaseUrl.value.replace(/\/+$/, '')
  const pairedHarnesses = snapshot.harnesses.filter((harness) => !harness.forgottenAt).length
  const pathLabel =
    setup.path === 'relay'
      ? 'Remote via relay'
      : setup.path === 'local'
        ? 'Local only'
        : 'Not chosen'

  return (
    <div className="space-y-4">
      {setup.requiredDone ? (
        <div className="rounded-popover border border-emerald-200 bg-emerald-50/70 p-3 dark:border-emerald-900 dark:bg-emerald-950/30">
          <Heading level={3} variant="body" className="leading-normal">
            Setup complete
          </Heading>
          <DescriptionList
            variant="caption"
            className="mt-2 grid gap-x-4 gap-y-1 leading-4 sm:grid-cols-3"
          >
            <div>
              <DescriptionTerm className="text-muted-foreground">Connection path</DescriptionTerm>
              <DescriptionDetails className="font-medium">{pathLabel}</DescriptionDetails>
            </div>
            <div>
              <DescriptionTerm className="text-muted-foreground">Harness</DescriptionTerm>
              <DescriptionDetails className="font-medium">
                {pairedHarnesses > 0 ? `${pairedHarnesses} paired` : 'Not paired'}
              </DescriptionDetails>
            </div>
            <div>
              <DescriptionTerm className="text-muted-foreground">Clients</DescriptionTerm>
              <DescriptionDetails className="font-medium">
                {snapshot.devices.filter((device) => device.revokedAt === undefined).length} paired
              </DescriptionDetails>
            </div>
          </DescriptionList>
          <Button asChild variant="outline" className="mt-2">
            <TextLink
              href={webUrl}
              target="_blank"
              rel="noreferrer"
              variant="quiet"
              className="hover:no-underline"
            >
              <ArrowSquareOutIcon className="size-3.5" aria-hidden="true" />
              Open Clara
            </TextLink>
          </Button>
        </div>
      ) : null}

      <div>
        {showHeading ? (
          <Heading level={3} variant="body" className="leading-normal">
            How Clara works
          </Heading>
        ) : null}
        <DescriptionList variant="caption" className="mt-1.5 divide-y divide-border leading-4">
          {CONCEPTS.map(([label, body]) => (
            <div key={label} className="flex gap-3 py-2">
              <DescriptionTerm className="w-20 shrink-0 font-medium">{label}</DescriptionTerm>
              <DescriptionDetails className="text-muted-foreground">{body}</DescriptionDetails>
            </div>
          ))}
        </DescriptionList>
      </div>
    </div>
  )
}
