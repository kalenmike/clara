import {
  OFFICIAL_SOURCE_ID,
  defaultRegistryConfig,
  findRegistrySource,
  readRegistryConfig,
  withOfficialRegistryOverride,
  writeRegistryConfig,
  type RegistryConfig,
  type RegistrySource,
} from '@clara/registry'
import { resolvePaths } from '../paths.ts'

/** The Ed25519 key baked into a release build. */
const RELEASE_PUBLIC_KEY_ENV = 'CLARA_RELEASE_PUBLIC_KEY'

export type RegistryConfigOptions = {
  path?: string
  env?: NodeJS.ProcessEnv
}

export function bakedReleasePublicKey(env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env[RELEASE_PUBLIC_KEY_ENV]?.trim() || undefined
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
  env: NodeJS.ProcessEnv = process.env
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
  env: NodeJS.ProcessEnv = process.env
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

/** Registry cache beside the rest of the command's cache. */
export function registryCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  return `${resolvePaths(env).cacheDir}/registry`
}
