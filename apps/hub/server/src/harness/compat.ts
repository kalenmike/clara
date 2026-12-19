import { HARNESS_PROTOCOL_VERSION, isHarnessProtocolSupported } from '@clara/harness-protocol'
import { ApiRequestError } from '../api/context.ts'
import type { HarnessConnection } from './types.ts'

export type HarnessProtocolIdentity = Pick<HarnessConnection, 'kind' | 'label' | 'protocolVersion'>

/**
 * Refuse an adapter whose protocol Clara no longer supports.
 *
 * Version 1 is still served through the hub's compatibility shim, so this is
 * not wired into live routes yet. A route that drops the shim can call it once
 * the adapter identity is known.
 */
export function assertHarnessProtocolSupported(connection: HarnessProtocolIdentity): void {
  if (isHarnessProtocolSupported(connection.protocolVersion)) return
  const reported =
    connection.protocolVersion === undefined ? 'unknown' : String(connection.protocolVersion)
  const identity = connection.label ? `${connection.label} (${connection.kind})` : connection.kind
  throw new ApiRequestError(
    409,
    'adapter_outdated',
    `Adapter ${identity} reports harness protocol ${reported}; Clara requires protocol ${HARNESS_PROTOCOL_VERSION}. Run \`clara adapters upgrade ${connection.kind}\` to update it.`,
    {
      kind: connection.kind,
      protocolVersion: connection.protocolVersion,
      requiredProtocolVersion: HARNESS_PROTOCOL_VERSION,
    }
  )
}
