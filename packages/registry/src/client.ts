/**
 * One registry source client: verified fetches, TTL cache, and health.
 *
 * Every document is fetched with a timeout and size limit, then hash-checked or
 * signature-checked by the caller. Artifacts are verified when downloaded.
 */

import {
  chmodSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import type {
  RegistryArtifact,
  RegistryInstallScript,
  RegistryMasterIndex,
  RegistryPackageManifest,
  RegistryPluginEntry,
  RegistryProviderIndex,
  RegistrySectionIndex,
  RegistryThemeFile,
  RegistryVersionManifest,
} from './types.ts'
import type { RegistrySource } from './config.ts'
import {
  parseRegistryMasterIndex,
  parseRegistryPackageManifest,
  parseRegistryProviderIndex,
  parseRegistrySectionIndex,
  parseRegistryVersionManifest,
  RegistryValidationError,
} from './schema.ts'
import { normalizeRegistryBaseUrl, resolveDownloadUrl, RegistryUrlError } from './url.ts'
import {
  assertDetachedSignature,
  RegistryHashError,
  RegistrySignatureError,
  sha256Hex,
  verifySha256,
} from './verify.ts'

export const REGISTRY_USER_AGENT = 'clara-registry'
export const DEFAULT_FETCH_TIMEOUT_MS = 15_000
export const DEFAULT_CACHE_TTL_MS = 5 * 60_000
export const DEFAULT_MAX_DOCUMENT_BYTES = 2 * 1024 * 1024
export const DEFAULT_MAX_ARTIFACT_BYTES = 256 * 1024 * 1024
const MAX_SIGNATURE_BYTES = 16 * 1024

export class RegistryFetchError extends Error {
  readonly url: string
  readonly kind: 'network' | 'http' | 'size' | 'body'
  readonly status?: number

  constructor(message: string, url: string, kind: RegistryFetchError['kind'], status?: number) {
    super(message)
    this.name = 'RegistryFetchError'
    this.url = url
    this.kind = kind
    this.status = status
  }
}

export type RegistrySourceStatus = 'ok' | 'unreachable' | 'invalid' | 'unsigned' | 'stale'

export type RegistrySourceCounts = {
  sections: number
  providers: number
  packages: number
  versions: number
  artifacts: number
  themes: number
  plugins: number
}

export type RegistrySourceHealth = {
  source: string
  url: string
  status: RegistrySourceStatus
  checkedAt: string
  signed: boolean
  verified: boolean
  fromCache: boolean
  stale: boolean
  counts: RegistrySourceCounts
  errors: string[]
}

export type RegistryVerifiedDocument<T> = {
  value: T
  bytes: Buffer
  url: string
  fromCache: boolean
  stale: boolean
  signed: boolean
  verified: boolean
}

export type RegistryFetchedFile = {
  bytes: Buffer
  url: string
  fromCache: boolean
  stale: boolean
}

export type RegistrySourceClientOptions = {
  source: RegistrySource
  fetchImpl?: typeof fetch
  now?: () => number
  timeoutMs?: number
  maxDocumentBytes?: number
  maxArtifactBytes?: number
  cacheTtlMs?: number
  cacheDir?: string
  allowStale?: boolean
}

type CachedBytes = {
  bytes: Buffer
  at: number
}

type GetBytesOptions = {
  maxBytes: number
  accept: string
  label: string
  expectedSha256?: string
  cache?: boolean
}

type ReadBytes = {
  bytes: Buffer
  fromCache: boolean
  stale: boolean
}

export class RegistrySourceClient {
  readonly source: RegistrySource
  readonly baseUrl: string
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly timeoutMs: number
  private readonly maxDocumentBytes: number
  private readonly maxArtifactBytes: number
  private readonly cacheTtlMs: number
  private readonly cacheDir?: string
  private readonly allowStale: boolean
  private readonly memory = new Map<string, CachedBytes>()

  constructor(options: RegistrySourceClientOptions) {
    this.source = {
      ...options.source,
      url: normalizeRegistryBaseUrl(options.source.url, `registries.${options.source.id}.url`),
    }
    this.baseUrl = this.source.url
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? Date.now
    this.timeoutMs = options.timeoutMs ?? DEFAULT_FETCH_TIMEOUT_MS
    this.maxDocumentBytes = options.maxDocumentBytes ?? DEFAULT_MAX_DOCUMENT_BYTES
    this.maxArtifactBytes = options.maxArtifactBytes ?? DEFAULT_MAX_ARTIFACT_BYTES
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
    this.cacheDir = options.cacheDir
    this.allowStale = options.allowStale ?? false
  }

  get id(): string {
    return this.source.id
  }

  get publicKey(): string | undefined {
    return this.source.publicKey
  }

  async fetchMasterIndex(): Promise<RegistryVerifiedDocument<RegistryMasterIndex>> {
    return this.fetchSignedDocument(
      `${this.baseUrl}/index.json`,
      parseRegistryMasterIndex,
      'master index'
    )
  }

  async fetchSectionIndex(
    ref: { url: string; sha256: string },
    parentUrl: string,
    options: { signed?: boolean } = {}
  ): Promise<RegistryVerifiedDocument<RegistrySectionIndex>> {
    const url = resolveDownloadUrl(ref.url, parentUrl, 'section index URL')
    const document = await this.fetchVerified(
      url,
      ref.sha256,
      parseRegistrySectionIndex,
      'section index'
    )
    if (!options.signed) return document
    return this.verifySignature(document, 'core section index')
  }

  async fetchProviderIndex(
    ref: { url: string; sha256: string },
    parentUrl: string
  ): Promise<RegistryVerifiedDocument<RegistryProviderIndex>> {
    const url = resolveDownloadUrl(ref.url, parentUrl, 'provider index URL')
    return this.fetchVerified(url, ref.sha256, parseRegistryProviderIndex, 'provider index')
  }

  async fetchPackageManifest(
    ref: { url: string; sha256: string },
    parentUrl: string
  ): Promise<RegistryVerifiedDocument<RegistryPackageManifest>> {
    const url = resolveDownloadUrl(ref.url, parentUrl, 'package manifest URL')
    return this.fetchVerified(url, ref.sha256, parseRegistryPackageManifest, 'package manifest')
  }

  async fetchVersionManifest(
    ref: { url: string; sha256: string },
    parentUrl: string
  ): Promise<RegistryVerifiedDocument<RegistryVersionManifest>> {
    const url = resolveDownloadUrl(ref.url, parentUrl, 'version manifest URL')
    return this.fetchVerified(url, ref.sha256, parseRegistryVersionManifest, 'version manifest')
  }

  async fetchArtifact(artifact: RegistryArtifact, parentUrl: string): Promise<RegistryFetchedFile> {
    const file = await this.fetchFile(
      artifact.url,
      artifact.sha256,
      parentUrl,
      this.maxArtifactBytes,
      'artifact'
    )
    if (file.bytes.length !== artifact.size) {
      throw new RegistryHashError(
        `${artifact.size} bytes`,
        `${file.bytes.length} bytes`,
        'artifact size'
      )
    }
    return file
  }

  async fetchTheme(theme: RegistryThemeFile, parentUrl: string): Promise<RegistryFetchedFile> {
    return this.fetchFile(theme.file, theme.sha256, parentUrl, this.maxArtifactBytes, 'theme file')
  }

  async fetchPlugin(plugin: RegistryPluginEntry, parentUrl: string): Promise<RegistryFetchedFile> {
    const file = await this.fetchFile(
      plugin.url,
      plugin.sha256,
      parentUrl,
      this.maxArtifactBytes,
      'plugin'
    )
    if (plugin.size !== undefined && file.bytes.length !== plugin.size) {
      throw new RegistryHashError(
        `${plugin.size} bytes`,
        `${file.bytes.length} bytes`,
        'plugin size'
      )
    }
    return file
  }

  async fetchInstallScript(
    script: RegistryInstallScript,
    parentUrl: string
  ): Promise<RegistryFetchedFile> {
    const file = await this.fetchFile(
      script.url,
      script.sha256,
      parentUrl,
      this.maxArtifactBytes,
      'install script'
    )
    if (script.size !== undefined && file.bytes.length !== script.size) {
      throw new RegistryHashError(
        `${script.size} bytes`,
        `${file.bytes.length} bytes`,
        'install script size'
      )
    }
    return file
  }

  async health(): Promise<RegistrySourceHealth> {
    const checkedAt = new Date(this.now()).toISOString()
    try {
      const master = await this.fetchMasterIndex()
      return healthResult(this, {
        status: master.stale ? 'stale' : master.signed ? 'ok' : 'unsigned',
        checkedAt,
        signed: master.signed,
        verified: master.verified,
        fromCache: master.fromCache,
        stale: master.stale,
        counts: { ...EMPTY_COUNTS, sections: Object.keys(master.value.sections).length },
        errors: [],
      })
    } catch (cause) {
      return healthResult(this, {
        status: registryStatusForError(cause),
        checkedAt,
        signed: false,
        verified: false,
        fromCache: false,
        stale: false,
        counts: { ...EMPTY_COUNTS },
        errors: [errorMessage(cause)],
      })
    }
  }

  /** Drop every in-memory entry for this source. Disk entries remain. */
  clearCache(): void {
    this.memory.clear()
  }

  private async fetchVerified<T>(
    url: string,
    sha256: string,
    parse: (value: unknown) => T,
    label: string
  ): Promise<RegistryVerifiedDocument<T>> {
    const read = await this.getBytes(url, {
      maxBytes: this.maxDocumentBytes,
      accept: 'application/json',
      label,
      expectedSha256: sha256,
    })
    return {
      ...read,
      ...this.parseDocument(read.bytes, parse, label, url),
      url,
      signed: false,
      verified: false,
    }
  }

  private async fetchSignedDocument<T>(
    url: string,
    parse: (value: unknown) => T,
    label: string
  ): Promise<RegistryVerifiedDocument<T>> {
    const read = await this.getBytes(url, {
      maxBytes: this.maxDocumentBytes,
      accept: 'application/json',
      label,
    })
    const document: RegistryVerifiedDocument<T> = {
      ...read,
      ...this.parseDocument(read.bytes, parse, label, url),
      url,
      signed: false,
      verified: false,
    }
    return this.verifySignature(document, label)
  }

  private async verifySignature<T>(
    document: RegistryVerifiedDocument<T>,
    label: string
  ): Promise<RegistryVerifiedDocument<T>> {
    const key = this.publicKey
    if (!key) return document
    const signature = await this.getBytes(signatureUrl(document.url), {
      maxBytes: MAX_SIGNATURE_BYTES,
      accept: 'application/octet-stream',
      label: `${label} signature`,
    })
    assertDetachedSignature(document.bytes, signature.bytes.toString('utf8'), key, label)
    return {
      ...document,
      signed: true,
      verified: true,
      stale: document.stale || signature.stale,
      fromCache: document.fromCache || signature.fromCache,
    }
  }

  private async fetchFile(
    reference: string,
    sha256: string,
    parentUrl: string,
    maxBytes: number,
    label: string
  ): Promise<RegistryFetchedFile> {
    const url = resolveDownloadUrl(reference, parentUrl, `${label} URL`)
    const read = await this.getBytes(url, {
      maxBytes,
      accept: 'application/octet-stream',
      label,
      expectedSha256: sha256,
      cache: false,
    })
    return { bytes: read.bytes, url, fromCache: read.fromCache, stale: read.stale }
  }

  private async getBytes(url: string, options: GetBytesOptions): Promise<ReadBytes> {
    const useCache = options.cache !== false
    const cached = useCache ? this.readCache(url) : undefined
    if (cached && this.fresh(cached)) {
      if (!options.expectedSha256 || sameHash(cached.bytes, options.expectedSha256)) {
        return { bytes: cached.bytes, fromCache: true, stale: false }
      }
      this.deleteCache(url)
    }

    try {
      const bytes = await this.fetchNetwork(url, options)
      if (options.expectedSha256) verifySha256(bytes, options.expectedSha256, options.label)
      if (useCache) this.writeCache(url, bytes)
      return { bytes, fromCache: false, stale: false }
    } catch (cause) {
      if (
        this.allowStale &&
        cached &&
        (!options.expectedSha256 || sameHash(cached.bytes, options.expectedSha256))
      ) {
        return { bytes: cached.bytes, fromCache: true, stale: true }
      }
      throw cause
    }
  }

  private async fetchNetwork(url: string, options: GetBytesOptions): Promise<Buffer> {
    let response: Response
    try {
      response = await this.fetchImpl(url, {
        headers: { accept: options.accept, 'user-agent': REGISTRY_USER_AGENT },
        cache: 'no-store',
        signal: AbortSignal.timeout(this.timeoutMs),
      })
    } catch (cause) {
      throw new RegistryFetchError(
        `Could not reach ${url} (${errorMessage(cause)}).`,
        url,
        'network'
      )
    }

    if (!response.ok) {
      throw new RegistryFetchError(
        `The registry answered ${response.status} for ${url}.`,
        url,
        'http',
        response.status
      )
    }

    const declared = Number(response.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > options.maxBytes) {
      await response.body?.cancel()
      throw new RegistryFetchError(`The ${options.label} is too large.`, url, 'size')
    }

    let bytes: Buffer
    try {
      bytes = Buffer.from(await response.arrayBuffer())
    } catch (cause) {
      throw new RegistryFetchError(
        `Could not read the ${options.label} (${errorMessage(cause)}).`,
        url,
        'body'
      )
    }
    if (bytes.length > options.maxBytes) {
      throw new RegistryFetchError(`The ${options.label} is too large.`, url, 'size')
    }
    return bytes
  }

  private parseDocument<T>(
    bytes: Buffer,
    parse: (value: unknown) => T,
    label: string,
    url: string
  ): { value: T } {
    let value: unknown
    try {
      value = JSON.parse(bytes.toString('utf8'))
    } catch {
      throw new RegistryValidationError(label, `at ${url} is not valid JSON`)
    }
    try {
      return { value: parse(value) }
    } catch (cause) {
      if (cause instanceof RegistryValidationError) {
        throw new RegistryValidationError(`${label} at ${url}`, cause.message)
      }
      throw cause
    }
  }

  private fresh(cached: CachedBytes): boolean {
    return this.now() - cached.at < this.cacheTtlMs
  }

  private readCache(url: string): CachedBytes | undefined {
    const memory = this.memory.get(url)
    if (memory) return memory
    if (!this.cacheDir) return undefined
    const path = join(this.cacheDir, sha256Hex(url))
    try {
      const stats = statSync(path)
      const bytes = readFileSync(path)
      const entry = { bytes, at: stats.mtimeMs }
      this.memory.set(url, entry)
      return entry
    } catch {
      return undefined
    }
  }

  private writeCache(url: string, bytes: Buffer): void {
    this.memory.set(url, { bytes, at: this.now() })
    if (!this.cacheDir) return
    try {
      mkdirSync(this.cacheDir, { recursive: true, mode: 0o700 })
      const path = join(this.cacheDir, sha256Hex(url))
      const temp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
      writeFileSync(temp, bytes, { mode: 0o600 })
      chmodSync(temp, 0o600)
      renameSync(temp, path)
    } catch {
      // A cache is optional; a read-only directory must not fail a registry load.
    }
  }

  private deleteCache(url: string): void {
    this.memory.delete(url)
    if (!this.cacheDir) return
    try {
      rmSync(join(this.cacheDir, sha256Hex(url)), { force: true })
    } catch {
      // Ignore cache cleanup failures.
    }
  }
}

const EMPTY_COUNTS: RegistrySourceCounts = {
  sections: 0,
  providers: 0,
  packages: 0,
  versions: 0,
  artifacts: 0,
  themes: 0,
  plugins: 0,
}

function healthResult(
  client: RegistrySourceClient,
  health: Omit<RegistrySourceHealth, 'source' | 'url'>
): RegistrySourceHealth {
  return { source: client.id, url: client.baseUrl, ...health }
}

export function registryStatusForError(cause: unknown): RegistrySourceStatus {
  if (cause instanceof RegistryFetchError) {
    return cause.kind === 'network' ? 'unreachable' : 'invalid'
  }
  if (cause instanceof RegistryHashError || cause instanceof RegistrySignatureError) {
    return 'invalid'
  }
  if (cause instanceof RegistryValidationError || cause instanceof RegistryUrlError) {
    return 'invalid'
  }
  return 'unreachable'
}

function signatureUrl(url: string): string {
  const parsed = new URL(url)
  parsed.pathname = `${parsed.pathname}.sig`
  return parsed.toString()
}

function sameHash(bytes: Buffer, expected: string): boolean {
  return sha256Hex(bytes) === expected.toLowerCase()
}

function errorMessage(cause: unknown): string {
  const text = cause instanceof Error ? cause.message : String(cause)
  return text.length > 240 ? `${text.slice(0, 237)}...` : text
}
