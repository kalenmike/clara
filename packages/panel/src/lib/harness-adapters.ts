import type { PanelClientInfo, PanelHarness, PanelHarnessTransport } from '@clara/shared-types'

/**
 * One paired harness adapter, joined to the live adapter session that carries
 * it when one is connected. The card and the settings dialog share this shape
 * so neither has to repeat the join or the fallback rules.
 */
export type HarnessAdapterRow = {
  harness: PanelHarness
  /** The live adapter session, when the adapter is connected. */
  client?: PanelClientInfo
  /** True for a connection whose credential was revoked with Forget. */
  forgotten: boolean
  /** Live transport when connected; the persisted pairing transport otherwise. */
  transport: PanelHarnessTransport
  /** The live session's last activity, else the last persisted sighting. */
  lastSeenAt?: string
  /** Only a live session knows when this connection started. */
  connectedAt?: string
  /** Lifetime requests on this session; absent while the adapter is offline. */
  requests?: number
  /** Traffic counters for this session; absent while monitoring is off. */
  bytesIn?: number
  bytesOut?: number
}

/** The state one adapter row can show in its connection column. */
export type HarnessAdapterConnectionState =
  'online' | 'error' | 'offline' | 'starting' | 'stopping' | 'forgotten'

/**
 * Reduce the stored connection flags to the states the table draws.
 * A forgotten adapter stays forgotten whatever it last reported, and an
 * adapter that is connected but cannot reach its harness is an error rather
 * than a successful connection. When the hub supplies a request-aware
 * lifecycle, its state is authoritative over the persisted flags.
 */
export function adapterConnectionState(harness: PanelHarness): HarnessAdapterConnectionState {
  if (harness.forgottenAt) return 'forgotten'
  if (harness.lifecycle) return harness.lifecycle.state
  if (!harness.online) return 'offline'
  if (harness.harnessReachable === false) return 'error'
  return 'online'
}

/** The short transport label shown beside a paired adapter. */
export function harnessTransportLabel(transport: PanelHarnessTransport): string {
  return transport
}

const CONNECTION_RANK: Record<HarnessAdapterConnectionState, number> = {
  online: 0,
  error: 1,
  starting: 2,
  stopping: 2,
  offline: 3,
  forgotten: 4,
}

/**
 * Join every paired harness to its live adapter session by `harnessId`, one row
 * per harness. The live session wins for transport, timing, and traffic so the
 * table describes the connection that exists now; the stored harness record
 * fills in what it still knows while the adapter is offline.
 *
 * Online adapters come first, then connected adapters whose harness is
 * unreachable, then offline ones, then forgotten ones at the bottom. The sort
 * is stable, so the hub's own order is kept within each group.
 */
export function harnessAdapterRows(
  harnesses: readonly PanelHarness[],
  clients: readonly PanelClientInfo[]
): HarnessAdapterRow[] {
  const live = liveSessionByHarness(clients)

  return harnesses
    .map((harness): HarnessAdapterRow => {
      const client = live.get(harness.harnessId)
      const lastSeenAt = client?.lastSeenAt ?? harness.lastSeenAt
      return {
        harness,
        ...(client ? { client } : {}),
        forgotten: Boolean(harness.forgottenAt),
        transport: client?.transport ?? harness.transport,
        ...(lastSeenAt ? { lastSeenAt } : {}),
        ...(client?.connectedAt ? { connectedAt: client.connectedAt } : {}),
        ...(client?.requestsTotal !== undefined ? { requests: client.requestsTotal } : {}),
        ...(client?.bytesIn !== undefined ? { bytesIn: client.bytesIn } : {}),
        ...(client?.bytesOut !== undefined ? { bytesOut: client.bytesOut } : {}),
      }
    })
    .sort(
      (left, right) =>
        CONNECTION_RANK[adapterConnectionState(left.harness)] -
        CONNECTION_RANK[adapterConnectionState(right.harness)]
    )
}

/**
 * Index the adapter sessions by harness id. A stale reconnect can briefly
 * leave two sessions for one harness, so the newest connection wins.
 */
function liveSessionByHarness(clients: readonly PanelClientInfo[]): Map<string, PanelClientInfo> {
  const live = new Map<string, PanelClientInfo>()
  for (const client of clients) {
    if (client.kind !== 'adapter' || !client.harnessId) continue
    const current = live.get(client.harnessId)
    if (!current || isNewerSession(client, current)) {
      live.set(client.harnessId, client)
    }
  }
  return live
}

function isNewerSession(next: PanelClientInfo, current: PanelClientInfo): boolean {
  return Date.parse(next.connectedAt) > Date.parse(current.connectedAt)
}
