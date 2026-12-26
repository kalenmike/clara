import type {
  AdapterInstallMethod,
  PanelHarness,
  PanelHarnessPairing,
  PanelHarnessSetupMode,
  PanelInstallDockerContainer,
  PanelInstallSshHost,
  PanelLocalAddress,
  PanelSshLink,
} from '@clara/shared-types'

/** The adapters this release can install, in the order the modal offers them. */
export { HARNESS_KINDS } from '@clara/shared-types'

/** The address family the adapter uses to reach the hub. */
export type HarnessTransportMode = 'relay' | 'docker' | 'local' | 'forward'

/** The ways an adapter can reach the hub. */
export type HarnessConnectionMode = 'relay' | 'direct' | 'forward'

export type HarnessTargetKind =
  'local-host' | 'container' | 'byo' | 'ssh-device' | 'ssh-link' | 'ssh-manual'

export type HarnessTargetChoice = {
  id: string
  group: 'local' | 'remote'
  kind: HarnessTargetKind
  label: string
  description?: string
  container?: string
  alias?: string
  hostname?: string
  user?: string
  port?: number
}

/**
 * The targets the wizard can offer. Configured SSH hosts and Docker containers
 * come from the hub machine when the panel can start installs, while hub host
 * links supply reverse-forward targets.
 */
export function harnessTargetOptions(input: {
  hasInstall: boolean
  containers: PanelInstallDockerContainer[]
  deviceSshHosts: PanelInstallSshHost[]
  sshLinks: PanelSshLink[]
}): HarnessTargetChoice[] {
  const options: HarnessTargetChoice[] = []
  if (input.hasInstall) {
    options.push({
      id: 'local-host',
      group: 'local',
      kind: 'local-host',
      label: 'Hub machine',
      description: 'The machine running the hub',
    })
    for (const container of input.containers) {
      options.push({
        id: `container:${container.name}`,
        group: 'local',
        kind: 'container',
        label: container.name,
        description: container.image,
        container: container.name,
      })
    }
  }
  options.push({
    id: 'byo',
    group: 'remote',
    kind: 'byo',
    label: 'BYO Network (You set it up)',
    description: 'No automatic install; use the generated install command',
  })
  if (input.hasInstall) {
    for (const host of input.deviceSshHosts) {
      options.push({
        id: `ssh-device:${host.alias}`,
        group: 'remote',
        kind: 'ssh-device',
        label: host.alias,
        description: `SSH host · SSH ${sshDestination(host.hostname, host.user, host.port)}`,
        alias: host.alias,
        hostname: host.hostname,
        ...(host.user ? { user: host.user } : {}),
        ...(host.port !== undefined ? { port: host.port } : {}),
      })
    }
  }
  for (const link of input.sshLinks) {
    const target = linkTarget(link)
    options.push({
      id: `ssh-link:${link.id}`,
      group: 'remote',
      kind: 'ssh-link',
      label: link.name,
      description: `Hub link · SSH ${target}`,
      ...(link.alias ? { alias: link.alias } : {}),
      ...(link.hostname ? { hostname: link.hostname } : {}),
      ...(link.user ? { user: link.user } : {}),
      ...(link.port !== undefined ? { port: link.port } : {}),
    })
  }
  options.push({
    id: 'ssh-manual',
    group: 'remote',
    kind: 'ssh-manual',
    label: 'SSH - Enter manually',
    description: 'SSH connection to a host you enter',
  })
  return options
}

function linkTarget(link: PanelSshLink): string {
  if (link.alias) return link.alias
  return sshDestination(link.hostname ?? 'unknown host', link.user, link.port)
}

function sshDestination(hostname: string, user?: string, port?: number): string {
  const destination = `${user ? `${user}@` : ''}${hostname}`
  return port !== undefined ? `${destination}:${port}` : destination
}

/**
 * Direct addresses that make sense for one target. Loopback never appears:
 * a local hub uses it implicitly only when the adapter runs on the same machine.
 */
export function directAddressCandidates(input: {
  targetKind: HarnessTargetKind
  detected: PanelLocalAddress[]
  containers: PanelInstallDockerContainer[]
  container?: string
  port: number
  dockerReachable: boolean
}): PanelLocalAddress[] {
  const candidates = new Map<string, PanelLocalAddress>()
  const add = (address: PanelLocalAddress) => {
    if (!candidates.has(address.url)) candidates.set(address.url, address)
  }

  if (input.targetKind === 'container' && input.dockerReachable) {
    const selected = input.containers.find((item) => item.name === input.container)
    for (const gateway of selected?.gateways ?? []) {
      const url = buildDirectSocketUrl(gateway, input.port, 'ws://127.0.0.1/ws')
      if (url) add({ scope: 'docker', host: gateway, url })
    }
    const internal = buildDirectSocketUrl('host.docker.internal', input.port, 'ws://127.0.0.1/ws')
    if (internal) {
      add({ scope: 'docker', host: 'host.docker.internal', url: internal })
    }
  }

  for (const address of input.detected) {
    if (address.scope === 'loopback') continue
    if (
      input.targetKind !== 'local-host' &&
      input.targetKind !== 'container' &&
      address.scope === 'docker'
    ) {
      continue
    }
    add(address)
  }

  return [...candidates.values()].filter((address) => address.url.length > 0)
}

/** The loopback URL a local target on the hub's own machine can use silently. */
export function implicitLoopbackDirect(input: {
  targetKind: HarnessTargetKind
  panelLocal: boolean
  hubUrl: string
}): boolean {
  return input.targetKind === 'local-host' && input.panelLocal && isLoopbackSocketUrl(input.hubUrl)
}

export function availableConnectionModes(input: {
  target: HarnessTargetChoice
  directAvailable: boolean
  relayUsable: boolean
}): HarnessConnectionMode[] {
  const ssh =
    input.target.kind === 'ssh-device' ||
    input.target.kind === 'ssh-link' ||
    input.target.kind === 'ssh-manual'
  return [
    ...(input.relayUsable ? (['relay'] as const) : []),
    ...(input.directAvailable ? (['direct'] as const) : []),
    ...(ssh ? (['forward'] as const) : []),
  ]
}

/**
 * Relay leads SSH targets when it is usable, with SSH reverse forward as the
 * fallback. Local targets prefer Direct when the hub and target share a
 * network, and BYO relies on Relay.
 */
export function defaultHarnessConnectionMode(input: {
  target: HarnessTargetChoice
  directAvailable: boolean
  panelLocal?: boolean
  relayUsable: boolean
}): HarnessConnectionMode {
  const ssh =
    input.target.kind === 'ssh-device' ||
    input.target.kind === 'ssh-link' ||
    input.target.kind === 'ssh-manual'
  if (input.target.kind === 'byo') return 'relay'
  if (ssh) return input.relayUsable ? 'relay' : 'forward'
  if (input.panelLocal === false) {
    if (input.relayUsable) return 'relay'
    return input.directAvailable ? 'direct' : 'relay'
  }
  if (input.directAvailable) return 'direct'
  return input.relayUsable ? 'relay' : 'direct'
}

export function harnessConnectionTransport(input: {
  connectionMode: HarnessConnectionMode
  target: HarnessTargetChoice
}): HarnessTransportMode {
  if (input.connectionMode === 'forward') return 'forward'
  if (input.connectionMode === 'relay') return 'relay'
  return input.target.kind === 'container' ? 'docker' : 'local'
}

/** The binary path setting a harness installer accepts, when the harness has one. */
export function harnessBinaryConfig(
  kind: string
): { label: string; placeholder: string } | undefined {
  if (kind === 'pi') return { label: 'Pi', placeholder: 'pi' }
  if (kind === 'codex') return { label: 'Codex', placeholder: 'codex' }
  if (kind === 'antigravity') return { label: 'Antigravity', placeholder: 'agy' }
  if (kind === 'claude') return { label: 'Claude Code', placeholder: 'claude' }
  if (kind === 'opencode') return { label: 'OpenCode', placeholder: 'opencode' }
  return undefined
}

export function harnessConnectionMethod(
  target: HarnessTargetChoice
): AdapterInstallMethod | undefined {
  if (target.kind === 'local-host') return 'local'
  if (target.kind === 'container') return 'docker'
  if (target.kind === 'ssh-device' || target.kind === 'ssh-link' || target.kind === 'ssh-manual') {
    return 'ssh'
  }
  return undefined
}

/** A pairing offer's transport, without calling a forward link Direct or Relay. */
export function harnessPairingTransportLabel(transport: PanelHarnessSetupMode): string {
  if (transport === 'relay') return 'Relay'
  if (transport === 'forward') return 'Forward'
  return 'Direct'
}

/**
 * Whether a direct URL points at the hub's own loopback. A remote or container
 * adapter cannot use it through the network.
 */
export function isLoopbackSocketUrl(url: string): boolean {
  const value = url.trim()
  if (!value) return false
  try {
    const host = new URL(value).hostname.replace(/^\[(.*)\]$/, '$1').toLowerCase()
    return host === '127.0.0.1' || host === '::1' || host === 'localhost'
  } catch {
    return false
  }
}

/**
 * Build the complete direct URL for a manually entered host and port, using
 * the hub's URL shape for the protocol, path, and default port format.
 */
export function buildDirectSocketUrl(
  host: string,
  port: string | number,
  baseUrl: string
): string | undefined {
  const hostname = host.trim().replace(/^\[(.*)\]$/, '$1')
  if (!hostname || /[\s/?#@]/.test(hostname) || /^[a-z]+:\/\//i.test(hostname)) return undefined
  const numericPort = typeof port === 'number' ? port : Number(port.trim())
  if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65_535) return undefined
  try {
    const base = new URL(baseUrl)
    const authority = hostname.includes(':') ? `[${hostname}]` : hostname
    const path = base.pathname && base.pathname !== '/' ? base.pathname : '/ws'
    const url = new URL(`${base.protocol}//${authority}:${numericPort}${path}`)
    return url.toString()
  } catch {
    return undefined
  }
}

/**
 * A pending adapter pairing is done once a harness of the same kind reports a
 * connection created or seen after the code was issued.
 */
export function findHarnessPairingConnection(
  pairing: Pick<PanelHarnessPairing, 'kind' | 'createdAt'>,
  harnesses: PanelHarness[]
): PanelHarness | undefined {
  const issuedAt = Date.parse(pairing.createdAt)
  if (Number.isNaN(issuedAt)) return undefined

  return harnesses.find((harness) => {
    if (harness.kind !== pairing.kind) return false
    const seenAt = harness.lastSeenAt ? Date.parse(harness.lastSeenAt) : Number.NaN
    const createdAt = Date.parse(harness.createdAt)
    return seenAt >= issuedAt || createdAt >= issuedAt
  })
}

export function isPairingRegistered(
  pairing: Pick<PanelHarnessPairing, 'kind' | 'createdAt'>,
  harnesses: PanelHarness[]
): boolean {
  return findHarnessPairingConnection(pairing, harnesses) !== undefined
}
