export type LocalMachineState =
  { status: 'loading' } | { status: 'ready'; hostname: string } | { status: 'unavailable' }

export type LocalMachineConnection = {
  wsUrl: string
  room: string
}

export type LocalMachineInput = {
  desktop: boolean
  desktopSettled: boolean
  desktopHostname?: string
  connection?: LocalMachineConnection | null
  hubMachineHostname?: string
  /** True once the running-tools response has arrived for a loopback web client. */
  responseLoaded: boolean
}

/** Lowercase, trim, and ignore the DNS trailing dot for hostname comparisons. */
export function normalizeHostname(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.trim().toLowerCase().replace(/\.+$/, '')
  return normalized.length > 0 ? normalized : undefined
}

export function hostnamesMatch(left: string | undefined, right: string | undefined): boolean {
  const leftName = normalizeHostname(left)
  const rightName = normalizeHostname(right)
  return leftName !== undefined && rightName !== undefined && leftName === rightName
}

/**
 * A browser is on the hub host only when it paired through the local room and
 * dials a loopback socket. Every relay room is remote, even when it reconnects
 * through a local tunnel.
 */
export function isLoopbackHubConnection(
  connection: LocalMachineConnection | null | undefined
): boolean {
  if (connection?.room !== 'local' || !connection.wsUrl) return false
  try {
    const url = new URL(connection.wsUrl)
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return false
    const hostname = normalizeHostname(url.hostname)?.replace(/^\[(.*)\]$/, '$1')
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1'
  } catch {
    return false
  }
}

/**
 * Decide whether this client can identify its own machine as local. Desktop
 * reports the OS hostname directly; a browser knows it only through the hub's
 * loopback machine name. Until the answer arrives, keep the state loading so
 * the page never flashes the unavailable explanation.
 */
export function resolveLocalMachine(input: LocalMachineInput): LocalMachineState {
  if (input.desktop) {
    if (!input.desktopSettled) return { status: 'loading' }
    const hostname = normalizeHostname(input.desktopHostname)
    return hostname ? { status: 'ready', hostname } : { status: 'unavailable' }
  }

  if (!isLoopbackHubConnection(input.connection)) return { status: 'unavailable' }
  if (!input.responseLoaded) return { status: 'loading' }
  const hostname = normalizeHostname(input.hubMachineHostname)
  return hostname ? { status: 'ready', hostname } : { status: 'unavailable' }
}
