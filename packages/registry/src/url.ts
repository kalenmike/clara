/**
 * URL rules shared by the config, schemas, and source client.
 *
 * A registry base always ends at `/v1`. Downloads may be HTTPS or HTTP on the
 * loopback interface so a local registry works without TLS.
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

export function loopbackHost(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  return LOOPBACK_NAMES.has(host)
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
  if (url.protocol === 'http:' && loopbackHost(url.hostname)) return
  throw new RegistryUrlError(`${label} must use HTTPS (or HTTP on loopback).`, url.toString())
}
