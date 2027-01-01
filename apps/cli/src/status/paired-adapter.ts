import type { PairedAdapterStatus } from '@clara/hub-server/status'
import type { PanelHarnessLifecycle } from '@clara/shared-types'

/** Hub pairing status plus the request-aware lifecycle when the hub exposes it. */
export type CliPairedAdapterStatus = PairedAdapterStatus & {
  lifecycle?: PanelHarnessLifecycle
}
