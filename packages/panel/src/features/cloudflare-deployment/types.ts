import type { PanelRelayTransport } from '@clara/shared-types'

export type CloudflareRelaySlotProps = {
  relay: PanelRelayTransport
  now: number
  onChanged: () => void
}
