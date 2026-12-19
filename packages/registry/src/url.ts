/**
 * URL rules shared by the config, schemas, and source client.
 *
 * A registry base always ends at `/v1`. Downloads may be HTTPS or HTTP on the
 * loopback interface or a private/local network literal so a local registry
 * works without TLS.
 */

export class RegistryUrlError extends Error {
  readonly value: string

  constructor(message: string, value: string) {
    super(message)
    this.name = 'RegistryUrlError'
    this.value = value
  }
}

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '::1'])
// eslint-disable-next-line no-control-regex -- control characters are rejected deliberately.
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/
const SAFE_RELATIVE = /^[A-Za-z0-9._~!$&'()*+,;=:@%/-]+$/

function normalizeHostname(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, '').toLowerCase()
}

export function loopbackHost(hostname: string): boolean {
  return LOOPBACK_NAMES.has(normalizeHostname(hostname))
}

/**
 * Whether a hostname may be contacted over plain HTTP. Allows loopback names
 * and IP literals on loopback, private, link-local, and Tailscale/CGNAT ranges.
 * Wildcard addresses and ordinary public hosts are rejected.
 */
export function allowsInsecureHttpHost(hostname: string): boolean {
  const host = normalizeHostname(hostname)
  if (LOOPBACK_NAMES.has(host)) return true
  if (host.includes(':')) return isAllowedLocalIpv6(host)
  return isAllowedLocalIpv4(host)
}

function isAllowedLocalIpv4(host: string): boolean {
  const parts = host.split('.')
  if (parts.length !== 4 || parts.some((part) => !/^(0|[1-9]\d{0,2})$/.test(part))) return false
  const octets = parts.map(Number)
  if (octets.some((octet) => octet > 255)) return false
  const [a, b] = octets as [number, number, number, number]
  if (a === 127) return true
  if (a === 10) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 169 && b === 254) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

function isAllowedLocalIpv6(host: string): boolean {
  const groups = parseIpv6(host)
  if (!groups) return false
  if (groups.every((group) => group === 0)) return false // `::` wildcard
  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1) return true // `::1`
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    const high = groups[6]!
    const low = groups[7]!
    return isAllowedLocalIpv4(`${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`)
  }
  const first = groups[0]!
  if ((first & 0xfe00) === 0xfc00) return true // fc00::/7
  if ((first & 0xffc0) === 0xfe80) return true // fe80::/10
  return false
}

function parseIpv6(host: string): number[] | null {
  if (!host.includes(':')) return null
  const halves = host.split('::')
  if (halves.length > 2) return null

  const parseHalf = (half: string): number[] | null => {
    if (!half) return []
    const tokens = half.split(':')
    const groups: number[] = []
    for (let index = 0; index < tokens.length; index += 1) {
      const token = tokens[index]!
      if (index === tokens.length - 1 && token.includes('.')) {
        const parts = token.split('.')
        if (parts.length !== 4 || parts.some((part) => !/^(0|[1-9]\d{0,2})$/.test(part))) {
          return null
        }
        const octets = parts.map(Number)
        if (octets.some((octet) => octet > 255)) return null
        groups.push(((octets[0]! << 8) | octets[1]!) & 0xffff)
        groups.push(((octets[2]! << 8) | octets[3]!) & 0xffff)
        continue
      }
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null
      groups.push(Number.parseInt(token, 16))
    }
    return groups
  }

  const left = parseHalf(halves[0]!)
  if (!left) return null
  if (halves.length === 1) {
    if (left.length !== 8) return null
    return left
  }
  const right = parseHalf(halves[1]!)
  if (!right || left.length + right.length >= 8) return null
  return [...left, ...new Array<number>(8 - left.length - right.length).fill(0), ...right]
}

/**
 * Validate and normalize a source URL. The returned value has no trailing
 * slash and ends with `/v1`.
 */
export function normalizeRegistryBaseUrl(value: string, label = 'registry URL'): string {
  const url = parseRegistryUrl(value, label)
  const path = url.pathname.replace(/\/+$/, '')
  url.pathname = path.endsWith('/v1') ? path : `${path}/v1`
  url.search = ''
  url.hash = ''
  return url.toString().replace(/\/+$/, '')
}

/** Parse a source URL and reject insecure, credentialed, or parameterized forms. */
export function parseRegistryUrl(value: string, label = 'registry URL'): URL {
  const text = value.trim()
  if (!text) throw new RegistryUrlError(`${label} must not be empty.`, value)

  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw new RegistryUrlError(`${label} is not a valid URL: ${text}`, value)
  }

  assertHttpProtocol(url, label)
  if (url.username || url.password) {
    throw new RegistryUrlError(`${label} must not contain credentials.`, value)
  }
  if (url.search) {
    throw new RegistryUrlError(`${label} must not contain a query string.`, value)
  }
  if (url.hash) {
    throw new RegistryUrlError(`${label} must not contain a fragment.`, value)
  }
  return url
}

/** Resolve a document or download reference against its parent URL. */
export function resolveDownloadUrl(reference: string, parent: string, label = 'URL'): string {
  const value = reference.trim()
  if (!value) throw new RegistryUrlError(`${label} must not be empty.`, reference)
  if (CONTROL_CHARACTERS.test(value) || value.includes('\\')) {
    throw new RegistryUrlError(`${label} contains an unsafe character.`, reference)
  }

  let url: URL
  try {
    url = new URL(value, parent)
  } catch {
    throw new RegistryUrlError(`${label} is not a valid URL: ${value}`, reference)
  }

  assertHttpProtocol(url, label)
  if (url.username || url.password) {
    throw new RegistryUrlError(`${label} must not contain credentials.`, reference)
  }
  return url.toString()
}

/** Validate a `file` field and reject traversal or absolute paths. */
export function assertSafeRelativeFile(value: string, label = 'file'): string {
  const file = value.trim()
  if (!file) throw new RegistryUrlError(`${label} must not be empty.`, value)
  if (file.length > 512) throw new RegistryUrlError(`${label} is too long.`, value)
  if (
    file.startsWith('/') ||
    file.startsWith('\\') ||
    file.includes('\\') ||
    CONTROL_CHARACTERS.test(file) ||
    !SAFE_RELATIVE.test(file)
  ) {
    throw new RegistryUrlError(`${label} must be a safe relative path.`, value)
  }
  const segments = file.split('/')
  if (segments.some((segment) => segment === '..' || segment === '.' || segment === '')) {
    throw new RegistryUrlError(`${label} must not contain relative path segments.`, value)
  }
  return file
}

function assertHttpProtocol(url: URL, label: string): void {
  if (url.protocol === 'https:') return
  if (url.protocol === 'http:' && allowsInsecureHttpHost(url.hostname)) return
  throw new RegistryUrlError(
    `${label} must use HTTPS (or HTTP on loopback or a private network).`,
    url.toString()
  )
}
