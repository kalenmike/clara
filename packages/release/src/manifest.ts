import { verify } from 'node:crypto'

export type ReleaseArtifact = {
  url: string
  sha256: string
  size: number
}

/**
 * The signed `v1/core/install.json` projection from the official registry.
 * The core version manifest still owns the authoritative artifact list; this
 * document lets the CLI and shell installer avoid walking the whole tree.
 */
export type CoreReleaseManifest = {
  schemaVersion: 1
  generatedAt?: string
  version: string
  tag?: string
  publishedAt?: string
  artifacts: Record<string, ReleaseArtifact>
}

export type FetchedCoreRelease = {
  manifest: CoreReleaseManifest
  bytes: Buffer
  signature: Buffer
}

export const CORE_RELEASE_PATH = 'core/install.json'
export const DEFAULT_REGISTRY_BASE_URL = 'https://registry.clara.kalenmichael.com/v1'

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/
const SHA256 = /^[a-f0-9]{64}$/i
const PLATFORM = /^[a-z0-9][a-z0-9_-]{0,31}$/

/**
 * The official registry base. A checkout or test may override it, but there is
 * no fallback host: an unavailable registry is an error the caller reports.
 */
export function releaseBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.CLARA_REGISTRY_URL?.trim() || env.CLARA_RELEASE_BASE_URL?.trim()
  return (configured || DEFAULT_REGISTRY_BASE_URL).replace(/\/+$/, '')
}

/** Parse and validate the signed core installer projection. */
export function parseCoreReleaseManifest(
  bytes: Buffer,
  options: { allowInsecure?: boolean } = {}
): CoreReleaseManifest {
  let value: Partial<CoreReleaseManifest>
  try {
    value = JSON.parse(bytes.toString('utf8')) as Partial<CoreReleaseManifest>
  } catch {
    throw new Error('The core release manifest is not valid JSON.')
  }
  if (value.schemaVersion !== 1) {
    throw new Error('The core release manifest has an unknown schema version.')
  }
  if (typeof value.version !== 'string' || !VERSION.test(value.version)) {
    throw new Error('The core release manifest has an invalid version.')
  }
  if (
    value.generatedAt !== undefined &&
    (typeof value.generatedAt !== 'string' || Number.isNaN(Date.parse(value.generatedAt)))
  ) {
    throw new Error('The core release manifest has an invalid generation date.')
  }
  if (
    value.publishedAt !== undefined &&
    (typeof value.publishedAt !== 'string' || Number.isNaN(Date.parse(value.publishedAt)))
  ) {
    throw new Error('The core release manifest has an invalid publication date.')
  }
  if (value.tag !== undefined && typeof value.tag !== 'string') {
    throw new Error('The core release manifest has an invalid tag.')
  }
  const artifacts = parseArtifacts(value.artifacts, options)
  if (Object.keys(artifacts).length === 0) {
    throw new Error('The core release manifest has no artifacts.')
  }
  return {
    schemaVersion: 1,
    ...(value.generatedAt ? { generatedAt: value.generatedAt } : {}),
    version: value.version,
    ...(value.tag ? { tag: value.tag } : {}),
    ...(value.publishedAt ? { publishedAt: value.publishedAt } : {}),
    artifacts,
  }
}

function parseArtifacts(
  value: Record<string, ReleaseArtifact> | undefined,
  options: { allowInsecure?: boolean }
): Record<string, ReleaseArtifact> {
  if (!value || typeof value !== 'object') {
    throw new Error('The core release manifest has no artifacts.')
  }
  const artifacts: Record<string, ReleaseArtifact> = {}
  for (const [platform, artifact] of Object.entries(value)) {
    if (!PLATFORM.test(platform)) {
      throw new Error(`The core release manifest has an invalid platform: ${platform}`)
    }
    if (!artifact || typeof artifact !== 'object') {
      throw new Error(`The core release manifest has no artifact for ${platform}.`)
    }
    const { url, sha256, size } = artifact as Partial<ReleaseArtifact>
    if (typeof url !== 'string' || !isAllowedUrl(url, options.allowInsecure)) {
      throw new Error(`The core artifact URL for ${platform} must use https.`)
    }
    if (typeof sha256 !== 'string' || !SHA256.test(sha256)) {
      throw new Error(`The core artifact for ${platform} has an invalid checksum.`)
    }
    if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) {
      throw new Error(`The core artifact for ${platform} has an invalid size.`)
    }
    artifacts[platform] = { url, sha256: sha256.toLowerCase(), size }
  }
  return artifacts
}

/**
 * Verify a detached Ed25519 signature over the exact manifest bytes.
 * `publicKey` is a PEM string or a base64 SPKI key.
 */
export function verifyManifestSignature(
  bytes: Buffer,
  signature: Buffer,
  publicKey: string
): boolean {
  const key = normalizeKey(publicKey)
  try {
    return verify(null, bytes, key, signature)
  } catch {
    return false
  }
}

export async function fetchCoreRelease(options: {
  baseUrl?: string
  publicKey?: string
  allowInsecure?: boolean
  fetchImpl?: typeof fetch
}): Promise<FetchedCoreRelease> {
  const base = (options.baseUrl ?? releaseBaseUrl()).replace(/\/+$/, '')
  const fetchImpl = options.fetchImpl ?? fetch
  const manifestUrl = `${base}/${CORE_RELEASE_PATH}`
  const [manifestResponse, signatureResponse] = await Promise.all([
    fetchImpl(manifestUrl, { signal: AbortSignal.timeout(20_000) }),
    fetchImpl(`${manifestUrl}.sig`, { signal: AbortSignal.timeout(20_000) }),
  ])
  if (!manifestResponse.ok) {
    throw new Error(`Could not read the core release manifest (HTTP ${manifestResponse.status}).`)
  }
  if (!signatureResponse.ok) {
    throw new Error(`Could not read the core release signature (HTTP ${signatureResponse.status}).`)
  }
  const bytes = Buffer.from(await manifestResponse.arrayBuffer())
  const signature = Buffer.from((await signatureResponse.text()).trim(), 'base64')
  const manifest = parseCoreReleaseManifest(bytes, { allowInsecure: options.allowInsecure })
  const publicKey = (options.publicKey ?? process.env.CLARA_RELEASE_PUBLIC_KEY)?.trim()
  if (!publicKey) {
    throw new Error('This build has no release public key, so it cannot verify updates.')
  }
  if (!verifyManifestSignature(bytes, signature, publicKey)) {
    throw new Error('The core release manifest signature did not match.')
  }
  return { manifest, bytes, signature }
}

function normalizeKey(value: string): string | Buffer {
  const trimmed = value.trim()
  if (trimmed.includes('BEGIN PUBLIC KEY')) return trimmed
  return Buffer.from(trimmed, 'base64')
}

function isAllowedUrl(value: string, allowInsecure: boolean | undefined): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || (allowInsecure === true && url.protocol === 'http:')
  } catch {
    return false
  }
}
