import {
  RegistrySet,
  detectPlatformTarget,
  type RegistryConfig,
  type RegistryResolution,
  type RegistrySource,
} from '@clara/registry'
import { registryCacheDir, resolutionRegistryConfig } from './config.ts'

export type RegistrySetFactoryOptions = {
  config?: RegistryConfig
  sources?: RegistrySource[]
  configPath?: string
  env?: NodeJS.ProcessEnv
  target?: string
  fetchImpl?: typeof fetch
  now?: () => number
  timeoutMs?: number
  cacheDir?: string
  allowStale?: boolean
}

/** Construct the CLI registry set with the standard cache and official key. */
export function createRegistrySet(options: RegistrySetFactoryOptions = {}): RegistrySet {
  const env = options.env ?? process.env
  const config = options.config ?? (options.sources ? undefined : resolutionRegistryConfig({ env }))
  return new RegistrySet({
    ...(config ? { config } : {}),
    ...(options.sources ? { sources: options.sources } : {}),
    ...(options.configPath ? { configPath: options.configPath } : {}),
    ...(options.env ? { env: options.env } : {}),
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    ...(options.allowStale !== undefined ? { allowStale: options.allowStale } : {}),
    cacheDir: options.cacheDir ?? registryCacheDir(env),
    target: options.target ?? safeTarget(),
  })
}

function safeTarget(): string | undefined {
  try {
    return detectPlatformTarget()
  } catch {
    return undefined
  }
}

export type AdapterRegistryQuery = {
  kind: string
  registry?: string
  version?: string
  target?: string
}

/** Resolve one adapter product, preferring the provider that owns adapters. */
export function resolveAdapter(
  set: RegistrySet,
  query: AdapterRegistryQuery
): Promise<RegistryResolution> {
  return set.resolve(
    {
      ...(query.registry ? { registry: query.registry } : {}),
      provider: 'clara',
      section: 'adapters',
      product: query.kind,
    },
    {
      ...(query.version ? { version: query.version } : {}),
      ...(query.target ? { target: query.target } : {}),
    }
  )
}
