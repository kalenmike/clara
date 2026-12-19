import {
  OFFICIAL_SOURCE_ID,
  defaultRegistryConfig,
  findRegistrySource,
  readRegistryConfig,
  releasePublicKey,
  withOfficialRegistryOverride,
  writeRegistryConfig,
  type RegistryConfig,
  type RegistrySource,
} from '@clara/registry'
import { resolvePaths } from '../paths.ts'

export type RegistryConfigOptions = {
  path?: string
  env?: NodeJS.ProcessEnv
}

export function bakedReleasePublicKey(env?: NodeJS.ProcessEnv): string | undefined {
  return releasePublicKey(env)
}

/**
 * The official source is always present and enabled, even if the file was
 * edited by hand. Its priority and trust may still change.
 */
export function ensureOfficialSource(config: RegistryConfig): RegistryConfig {
  const fallback = defaultRegistryConfig().registries[OFFICIAL_SOURCE_ID]!
  const existing = config.registries[OFFICIAL_SOURCE_ID] ?? fallback
  const registries = { ...config.registries }
  delete registries[OFFICIAL_SOURCE_ID]
  return {
    schemaVersion: 1,
    registries: {
      [OFFICIAL_SOURCE_ID]: { ...existing, enabled: true },
      ...registries,
    },
  }
}

/**
 * Add the baked key to the official source for signature verification. The
 * key is not persisted: a later build may carry a newer one.
 */
export function withOfficialPublicKey(
  config: RegistryConfig,
  env?: NodeJS.ProcessEnv
): RegistryConfig {
  const ensured = ensureOfficialSource(config)
  const official = ensured.registries[OFFICIAL_SOURCE_ID]!
  const publicKey = official.publicKey ?? bakedReleasePublicKey(env)
  const rest = { ...ensured.registries }
  delete rest[OFFICIAL_SOURCE_ID]
  return {
    schemaVersion: 1,
    registries: {
      [OFFICIAL_SOURCE_ID]: publicKey ? { ...official, publicKey } : official,
      ...rest,
    },
  }
}

/** Read the on-disk config without injecting the baked official key. */
export function readCliRegistryConfig(options: RegistryConfigOptions = {}): RegistryConfig {
  return ensureOfficialSource(readRegistryConfig(options))
}

export function writeCliRegistryConfig(
  config: RegistryConfig,
  options: Omit<RegistryConfigOptions, 'path'> & { path?: string } = {}
): string {
  return writeRegistryConfig(ensureOfficialSource(config), options)
}

/** The config a RegistrySet should load, with the official key and URL applied. */
export function resolutionRegistryConfig(options: RegistryConfigOptions = {}): RegistryConfig {
  return withOfficialRegistryOverride(
    withOfficialPublicKey(readCliRegistryConfig(options), options.env),
    options.env
  )
}

export function officialRegistrySource(
  config: RegistryConfig,
  env?: NodeJS.ProcessEnv
): RegistrySource {
  const source = findRegistrySource(
    withOfficialRegistryOverride(withOfficialPublicKey(config, env), env),
    OFFICIAL_SOURCE_ID
  )
  if (!source) throw new Error('The official registry source is missing.')
  return source
}

export function isOfficialSource(id: string): boolean {
  return id === OFFICIAL_SOURCE_ID
}

/**
 * Resolve one configured source for an explicit update. Official gains the
 * baked/overridden settings; every other source must exist and be enabled.
 */
export function registrySourceForUpdate(
  config: RegistryConfig,
  id: string,
  env: NodeJS.ProcessEnv = process.env
): RegistrySource {
  if (isOfficialSource(id)) return officialRegistrySource(config, env)
  const source = findRegistrySource(withOfficialPublicKey(config, env), id)
  if (!source) throw new Error(`Registry source "${id}" is not configured.`)
  if (!source.enabled) throw new Error(`Registry source "${id}" is disabled.`)
  return source
}

/** Registry cache beside the rest of the command's cache. */
export function registryCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  return `${resolvePaths(env).cacheDir}/registry`
}
