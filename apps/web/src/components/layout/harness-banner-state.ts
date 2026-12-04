import type { ClaraHarnessConnection } from '@clara/api-contract'
import { harnessHostSummary } from '@clara/shared-types'

export type HarnessBannerHarness = Pick<
  ClaraHarnessConnection,
  'label' | 'kind' | 'online' | 'outdated' | 'protocolVersion' | 'requiredProtocolVersion' | 'host'
>

export type HarnessBanners = {
  /** Set when no harness is paired, or every paired harness is offline. */
  offline?: string
  /** Set when at least one adapter reports an older harness protocol. */
  outdated?: {
    message: string
    commands: string[]
  }
}

function describeHarness(harness: HarnessBannerHarness): string {
  return [harness.label, harnessHostSummary(harness.host)].filter(Boolean).join(' · ')
}

function protocolSummary(harness: HarnessBannerHarness): string {
  const reported = harness.protocolVersion ?? 'unknown'
  return harness.requiredProtocolVersion === undefined
    ? `protocol ${reported}`
    : `protocol ${reported} (needs ${harness.requiredProtocolVersion})`
}

/**
 * Keep the offline and outdated banners separate: an adapter can be offline
 * because of its transport while its recorded protocol is also too old. The
 * offline line stays about reachability, and the outdated line names the
 * upgrade command the operator has to run on that harness host.
 */
export function harnessBanners(harnesses: readonly HarnessBannerHarness[]): HarnessBanners {
  const offline = harnesses.filter((harness) => !harness.online)
  const unavailable = harnesses.length === 0 || offline.length === harnesses.length
  const offlineMessage = unavailable
    ? harnesses.length === 0
      ? 'No harness is paired yet. Add an adapter in the hub panel.'
      : `Offline: ${offline.map(describeHarness).join(', ')}.`
    : undefined

  const outdated = harnesses.filter((harness) => harness.outdated === true)
  const commands = [...new Set(outdated.map((harness) => `clara adapter upgrade ${harness.kind}`))]
  return {
    ...(offlineMessage ? { offline: offlineMessage } : {}),
    ...(outdated.length > 0
      ? {
          outdated: {
            message: `${outdated
              .map((harness) => `${describeHarness(harness)} reports ${protocolSummary(harness)}`)
              .join('; ')}.`,
            commands,
          },
        }
      : {}),
  }
}
