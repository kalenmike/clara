/**
 * Shared cached view of `~/.config/clara/config.json`.
 *
 * The CLI, the registry tooling, and the hub all write the same owner-only
 * file. This store never parses or rewrites it by hand: reads and writes go
 * through the shared helpers, and a cached snapshot is reused until the file's
 * mtime or size changes. A broken file is reported instead of crashing the
 * caller, and the last good snapshot remains usable.
 */

import { statSync } from 'node:fs'
import {
  defaultRegistryConfig,
  readRegistryConfig,
  registrySources,
  withOfficialRegistryOverride,
  writeRegistryConfig,
  type RegistryConfig,
  type RegistrySource,
} from './config.ts'

export type RegistryConfigSnapshot = {
  path: string
  config: RegistryConfig
  sources: RegistrySource[]
  /** Opaque revision used to rebuild the RegistrySet only when the file changes. */
  revision: string
  loadedAt: number
  error?: string
}

export type RegistryConfigStoreOptions = {
  path: string
  env?: NodeJS.ProcessEnv
  now?: () => number
}

export class RegistryConfigStore {
  private readonly path: string
  private readonly env: NodeJS.ProcessEnv
  private readonly now: () => number
  private cached?: RegistryConfigSnapshot

  constructor(options: RegistryConfigStoreOptions) {
    this.path = options.path
    this.env = options.env ?? process.env
    this.now = options.now ?? Date.now
  }

  configPath(): string {
    return this.path
  }

  read(): RegistryConfigSnapshot {
    const revision = this.revision()
    if (this.cached && this.cached.revision === revision) return this.cached

    let config: RegistryConfig
    let error: string | undefined
    try {
      config = readRegistryConfig({ path: this.path, env: this.env })
    } catch (cause) {
      error = errorMessage(cause)
      config = this.cached?.config ?? defaultRegistryConfig()
    }
    const snapshot: RegistryConfigSnapshot = {
      path: this.path,
      config,
      sources: registrySources(withOfficialRegistryOverride(config, this.env)),
      revision: this.revision(),
      loadedAt: this.now(),
      ...(error ? { error } : {}),
    }
    this.cached = snapshot
    return snapshot
  }

  /** Update through the shared helpers, then publish the new snapshot. */
  update(mutate: (config: RegistryConfig) => void): RegistryConfigSnapshot {
    const current = readRegistryConfig({ path: this.path, env: this.env })
    mutate(current)
    writeRegistryConfig(current, { path: this.path, env: this.env })
    this.cached = undefined
    return this.read()
  }

  private revision(): string {
    try {
      const stat = statSync(this.path)
      return `${stat.mtimeMs}:${stat.size}`
    } catch {
      return 'missing'
    }
  }
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
