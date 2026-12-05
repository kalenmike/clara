import type { ClaraConnectionSnapshot } from '@clara/sdk'

/**
 * True when the paired device reaches the hub through the relay.
 *
 * `relayStatus` exists for local connections too: the SDK builds the relay
 * transport for every connection and immediately emits its idle state. The
 * paired room is the transport signal instead. A `local` room is the loopback
 * socket; every other room is carried by the relay.
 */
export function isRelayed(snapshot: Pick<ClaraConnectionSnapshot, 'config' | 'attempt'>): boolean {
  const active = snapshot.config ?? snapshot.attempt
  return active !== null && active.room !== 'local'
}
