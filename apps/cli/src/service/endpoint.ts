import { networkInterfaces, type NetworkInterfaceInfo } from 'node:os'

export type InterfaceMap = NodeJS.Dict<NetworkInterfaceInfo[]>

type PreferredEndpoint = {
  url: string
  host: string
  /** True when the service listens on every interface. */
  wildcard: boolean
}

const WILDCARD_HOSTS = new Set(['0.0.0.0', '::', '[::]'])

/**
 * Replace a loopback display URL with a dialable address when the service
 * reports a wildcard or non-loopback bind. Probing still uses loopback; only
 * the endpoint shown to the user changes.
 */
export function preferredEndpoint(
  url: string,
  bindHost: string | undefined,
  interfaces: InterfaceMap = networkInterfaces()
): PreferredEndpoint {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return { url, host: bindHost ?? '', wildcard: false }
  }

  const current = parsed.hostname
  if (!bindHost) return { url, host: current, wildcard: false }

  const bind = normalizeHost(bindHost)
  if (isLoopbackHost(bind)) {
    // Keep an explicitly advertised non-loopback URL when the listener itself
    // is loopback; only rewrite a loopback display.
    return { url, host: current, wildcard: false }
  }

  const wildcard = isWildcardHost(bind)
  const host = wildcard ? preferredHost(interfaces) : bind
  if (!host || host === current) return { url, host: current, wildcard }
  return { url: replaceHost(parsed, host), host, wildcard }
}

/** The most obvious address a remote machine can dial, falling back to loopback. */
export function preferredHost(interfaces: InterfaceMap = networkInterfaces()): string {
  const lan = addresses(interfaces, (name) => !isIgnoredInterface(name))
  if (lan[0]) return lan[0]
  const docker = addresses(interfaces, isDockerBridgeInterface)
  return docker[0] ?? '127.0.0.1'
}

export function isWildcardHost(host: string): boolean {
  return WILDCARD_HOSTS.has(normalizeHost(host))
}

export function isLoopbackHost(host: string): boolean {
  const value = normalizeHost(host)
  return value === '127.0.0.1' || value === '::1' || value === 'localhost'
}

/**
 * Rank an endpoint for display. A wildcard listener is the least specific but
 * is rewritten to a dialable address; a concrete non-loopback address wins
 * over loopback, which is always last.
 */
function endpointPriority(url: string): number {
  try {
    const host = new URL(url).hostname
    if (isWildcardHost(host)) return 0
    if (isLoopbackHost(host)) return 2
    return 1
  } catch {
    return 1
  }
}

/**
 * Pick the highest-privilege active endpoint from candidate URLs. Wildcard
 * hosts are rewritten with the interface helper, concrete non-loopback hosts
 * come next, and loopback is the last resort.
 */
export function selectEndpointUrl(
  urls: readonly string[],
  bindHost?: string,
  interfaces: InterfaceMap = networkInterfaces()
): string | undefined {
  const candidates: string[] = []
  for (const url of urls) {
    if (!url) continue
    let host: string | undefined
    if (bindHost) {
      candidates.push(preferredEndpoint(url, bindHost, interfaces).url)
      continue
    }
    try {
      host = new URL(url).hostname
    } catch {
      candidates.push(url)
      continue
    }
    if (host && isWildcardHost(host)) {
      const rewritten = preferredEndpoint(url, host, interfaces)
      candidates.push(rewritten.url)
      if (rewritten.url !== url) candidates.push(url)
      continue
    }
    candidates.push(url)
  }
  return [...candidates].sort((a, b) => endpointPriority(a) - endpointPriority(b))[0]
}

function addresses(interfaces: InterfaceMap, include: (name: string) => boolean): string[] {
  const found: string[] = []
  for (const [name, entries] of Object.entries(interfaces)) {
    if (!include(name)) continue
    for (const entry of entries ?? []) {
      if (!isIpv4(entry) || entry.internal) continue
      if (entry.address.startsWith('169.254.')) continue
      if (!found.includes(entry.address)) found.push(entry.address)
    }
  }
  return found
}

function isIpv4(entry: NetworkInterfaceInfo): boolean {
  return entry.family === 'IPv4' || (entry.family as unknown) === 4
}

function isDockerBridgeInterface(name: string): boolean {
  return name === 'docker0' || name === 'docker_gwbridge' || name.startsWith('br-')
}

function isIgnoredInterface(name: string): boolean {
  return (
    name === 'lo' ||
    name.startsWith('docker') ||
    name.startsWith('br-') ||
    name.startsWith('veth') ||
    name.startsWith('virbr') ||
    name.startsWith('vmnet') ||
    name.startsWith('vboxnet')
  )
}

function normalizeHost(host: string): string {
  return host.trim().replace(/^\[(.*)\]$/, '$1')
}

function replaceHost(parsed: URL, host: string): string {
  const formatted = host.includes(':') ? `[${host}]` : host
  const authority = `${formatted}${parsed.port ? `:${parsed.port}` : ''}`
  const path = parsed.pathname === '/' ? '' : parsed.pathname
  return `${parsed.protocol}//${authority}${path}${parsed.search}${parsed.hash}`
}
