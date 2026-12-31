/**
 * The local registry configuration at `~/.config/clara/config.json`
 * (or `$CLARA_CONFIG_DIR/config.json`).
 *
 * The file is small, owner-only, and replaced atomically so a reader never sees
 * a partial config. A missing file seeds the hosted `official` source.
 */

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { randomBytes } from 'node:crypto'
import { REGISTRY_SOURCE_ID_PATTERN, type RegistrySection } from './types.ts'
import { normalizeRegistryBaseUrl, RegistryUrlError } from './url.ts'
import { DEFAULT_REGISTRY_URL, officialRegistryUrl } from './defaults.ts'

export { DEFAULT_REGISTRY_URL, officialRegistryUrl }

export const REGISTRY_CONFIG_SCHEMA_VERSION = 1
export const OFFICIAL_SOURCE_ID = 'official'
export const DEV_SOURCE_ID = 'dev'
export const REGISTRY_CONFIG_FILE = 'config.json'
export const DEFAULT_INSTALL_KEEP_VERSIONS = 3

export type RegistrySourceConfig = {
  url: string
  /** Higher wins when two sources publish the same provider/section/product. */
  priority: number
  /** Only trusted sources may shadow the official `clara` provider. */
  trusted: boolean
  enabled: boolean
  /** PEM or base64 SPKI Ed25519 public key. */
  publicKey?: string
}

export type RegistryInstallConfig = {
  /** How many installed versions to retain when pruning. */
  keepVersions: number
}

export type RegistryConfig = {
  schemaVersion: typeof REGISTRY_CONFIG_SCHEMA_VERSION
  registries: Record<string, RegistrySourceConfig>
  install?: RegistryInstallConfig
}

export type RegistrySource = RegistrySourceConfig & { id: string }

export class RegistryConfigError extends Error {
  readonly path?: string

  constructor(message: string, path?: string) {
    super(path ? `${path}: ${message}` : message)
    this.name = 'RegistryConfigError'
    this.path = path
  }
}

export function defaultRegistryConfig(): RegistryConfig {
  return {
    schemaVersion: REGISTRY_CONFIG_SCHEMA_VERSION,
    registries: {
      [OFFICIAL_SOURCE_ID]: {
        url: DEFAULT_REGISTRY_URL,
        priority: 100,
        trusted: true,
        enabled: true,
      },
    },
  }
}

/**
 * Return a copy of the config whose official source uses `CLARA_REGISTRY_URL`.
 * The override stays in memory; callers write the on-disk config directly so a
 * development or release build never rewrites a user's saved source.
 */
export function withOfficialRegistryOverride(
  config: RegistryConfig,
  env: NodeJS.ProcessEnv = process.env
): RegistryConfig {
  if (!env.CLARA_REGISTRY_URL?.trim()) return config
  const official = config.registries[OFFICIAL_SOURCE_ID]
  if (!official) return config
  return {
    ...config,
    registries: {
      ...config.registries,
      [OFFICIAL_SOURCE_ID]: {
        ...official,
        url: normalizeRegistryBaseUrl(officialRegistryUrl(env), 'CLARA_REGISTRY_URL'),
      },
    },
  }
}

/** A local source for `clara dev registry publish`, disabled by default? No: local is explicit. */
export function createDevRegistrySource(
  url: string,
  overrides: Partial<Omit<RegistrySourceConfig, 'url'>> = {}
): RegistrySourceConfig {
  return {
    url: normalizeRegistryBaseUrl(url, 'dev registry URL'),
    priority: overrides.priority ?? 1000,
    trusted: overrides.trusted ?? true,
    enabled: overrides.enabled ?? true,
    ...(overrides.publicKey ? { publicKey: overrides.publicKey } : {}),
  }
}

export function registryConfigDir(env: NodeJS.ProcessEnv = process.env): string {
  const override = env.CLARA_CONFIG_DIR?.trim()
  if (override) return resolve(override)
  return join(homedir(), '.config', 'clara')
}

export function registryConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(registryConfigDir(env), REGISTRY_CONFIG_FILE)
}

export type ReadRegistryConfigOptions = {
  path?: string
  env?: NodeJS.ProcessEnv
  /** Seed the default file when it is missing. Defaults to true. */
  seed?: boolean
}

/** Read, validate, and normalize the config, seeding it when missing. */
export function readRegistryConfig(options: ReadRegistryConfigOptions = {}): RegistryConfig {
  const path = options.path ?? registryConfigPath(options.env)
  if (!existsSync(path)) {
    if (options.seed === false) {
      throw new RegistryConfigError('registry config does not exist', path)
    }
    const config = defaultRegistryConfig()
    writeRegistryConfig(config, { path })
    return config
  }

  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (cause) {
    throw new RegistryConfigError(`cannot read (${message(cause)})`, path)
  }

  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new RegistryConfigError('is not valid JSON', path)
  }
  return validateRegistryConfig(value, path)
}

export type WriteRegistryConfigOptions = {
  path?: string
  env?: NodeJS.ProcessEnv
}

/** Validate and atomically replace the config with owner-only permissions. */
export function writeRegistryConfig(
  config: RegistryConfig,
  options: WriteRegistryConfigOptions = {}
): string {
  const path = options.path ?? registryConfigPath(options.env)
  const normalized = validateRegistryConfig(config, path)
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const temp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
  try {
    writeFileSync(temp, `${JSON.stringify(normalized, null, 2)}\n`, { mode: 0o600 })
    chmodSync(temp, 0o600)
    renameSync(temp, path)
    chmodSync(path, 0o600)
  } catch (cause) {
    throw new RegistryConfigError(`cannot write (${message(cause)})`, path)
  }
  return path
}

/** Parse and normalize unknown config JSON. */
export function validateRegistryConfig(value: unknown, path?: string): RegistryConfig {
  if (!isRecord(value)) throw new RegistryConfigError('must be a JSON object', path)
  if (value.schemaVersion !== REGISTRY_CONFIG_SCHEMA_VERSION) {
    throw new RegistryConfigError(`schemaVersion must be ${REGISTRY_CONFIG_SCHEMA_VERSION}`, path)
  }
  if (!isRecord(value.registries)) {
    throw new RegistryConfigError('registries must be an object', path)
  }
  const ids = Object.keys(value.registries)
  if (ids.length === 0) throw new RegistryConfigError('registries must not be empty', path)

  const registries: Record<string, RegistrySourceConfig> = {}
  for (const id of ids) {
    if (!REGISTRY_SOURCE_ID_PATTERN.test(id)) {
      throw new RegistryConfigError(
        `registries.${id} must be 1-32 lowercase letters, numbers, or dashes`,
        path
      )
    }
    registries[id] = parseSource(value.registries[id], id, path)
  }
  const install = value.install === undefined ? undefined : parseInstall(value.install, path)
  return {
    schemaVersion: REGISTRY_CONFIG_SCHEMA_VERSION,
    registries,
    ...(install ? { install } : {}),
  }
}

function parseInstall(value: unknown, path?: string): RegistryInstallConfig {
  const installPath = path ? `${path}: install` : 'install'
  if (!isRecord(value)) throw new RegistryConfigError('must be an object', installPath)
  const keepVersions = value.keepVersions
  if (
    keepVersions !== undefined &&
    (typeof keepVersions !== 'number' || !Number.isSafeInteger(keepVersions) || keepVersions <= 0)
  ) {
    throw new RegistryConfigError(
      'keepVersions must be a positive integer',
      `${installPath}.keepVersions`
    )
  }
  return {
    keepVersions:
      keepVersions === undefined ? DEFAULT_INSTALL_KEEP_VERSIONS : (keepVersions as number),
  }
}

/** The configured number of installed versions to retain. */
export function installKeepVersions(config?: Pick<RegistryConfig, 'install'>): number {
  return config?.install?.keepVersions ?? DEFAULT_INSTALL_KEEP_VERSIONS
}

/**
 * Read the configured install retention without seeding the config file.
 * Missing or invalid configs fall back to the default.
 */
export function readInstallKeepVersions(options?: {
  path?: string
  env?: NodeJS.ProcessEnv
}): number {
  try {
    const config = readRegistryConfig({ ...options, seed: false })
    return installKeepVersions(config)
  } catch {
    return DEFAULT_INSTALL_KEEP_VERSIONS
  }
}

/** All configured sources as a list, preserving the config order. */
export function registrySources(config: RegistryConfig): RegistrySource[] {
  return Object.entries(config.registries).map(([id, source]) => ({ id, ...source }))
}

export function enabledRegistrySources(config: RegistryConfig): RegistrySource[] {
  return registrySources(config).filter((source) => source.enabled)
}

export function findRegistrySource(config: RegistryConfig, id: string): RegistrySource | undefined {
  const source = config.registries[id]
  return source ? { id, ...source } : undefined
}

function parseSource(value: unknown, id: string, path?: string): RegistrySourceConfig {
  const sourcePath = path ? `${path}: registries.${id}` : `registries.${id}`
  if (!isRecord(value)) throw new RegistryConfigError('must be an object', sourcePath)
  if (typeof value.url !== 'string') {
    throw new RegistryConfigError('url must be a string', sourcePath)
  }
  let url: string
  try {
    url = normalizeRegistryBaseUrl(value.url, `registries.${id}.url`)
  } catch (cause) {
    throw new RegistryConfigError(message(cause), sourcePath)
  }
  if (typeof value.priority !== 'number' || !Number.isSafeInteger(value.priority)) {
    throw new RegistryConfigError('priority must be an integer', sourcePath)
  }
  if (typeof value.trusted !== 'boolean') {
    throw new RegistryConfigError('trusted must be a boolean', sourcePath)
  }
  if (typeof value.enabled !== 'boolean') {
    throw new RegistryConfigError('enabled must be a boolean', sourcePath)
  }
  if (value.publicKey !== undefined) {
    if (typeof value.publicKey !== 'string' || value.publicKey.trim().length === 0) {
      throw new RegistryConfigError('publicKey must be a non-empty string', sourcePath)
    }
    if (value.publicKey.length > 8_192) {
      throw new RegistryConfigError('publicKey is too long', sourcePath)
    }
  }
  return {
    url,
    priority: value.priority,
    trusted: value.trusted,
    enabled: value.enabled,
    ...(value.publicKey !== undefined ? { publicKey: value.publicKey.trim() } : {}),
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function message(cause: unknown): string {
  if (cause instanceof RegistryUrlError || cause instanceof Error) return cause.message
  return String(cause)
}

/** The canonical section order used by search output and docs. */
export const REGISTRY_SECTION_ORDER: readonly RegistrySection[] = [
  'core',
  'interfaces',
  'adapters',
  'plugins',
  'themes',
]
