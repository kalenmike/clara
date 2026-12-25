import { join } from 'node:path'
import {
  adapterPaths,
  loadIdentity as loadAdapterIdentity,
  removeAdapterConfig,
  removeIdentity as removeAdapterIdentity,
  writeAdapterConfig,
} from '@clara/adapter-runtime'
import type { AdapterConfig as GenericAdapterConfig, AdapterIdentity } from '@clara/adapter-runtime'

/**
 * Harness-specific adapter config. Authentication is never stored here: the
 * adapter runs the user's installed `agy`, which reads its own login.
 */
export type AntigravityConfig = {
  /** Absolute path to the `agy` binary. Resolved at install time. */
  agyPath?: string
  /** Default model for new threads, such as `gemini-helium`. */
  model?: string
  /** Default thinking level for new threads, such as `low`. */
  effort?: string
  /** Minutes an idle `agy` process is kept alive. Defaults to 15. */
  idleTimeoutMinutes?: number
  /** Maximum live `agy` processes. Idle processes are evicted first. Defaults to 3. */
  maxProcesses?: number
}

export type AdapterConfig = GenericAdapterConfig<{ antigravity: AntigravityConfig }>

export function antigravityPaths(env: NodeJS.ProcessEnv = process.env) {
  return adapterPaths('antigravity', env)
}

export function adapterConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  return antigravityPaths(env).configPath
}

export function adapterLogPath(env: NodeJS.ProcessEnv = process.env): string {
  return antigravityPaths(env).logPath
}

export function adapterDataDir(env: NodeJS.ProcessEnv = process.env): string {
  return antigravityPaths(env).dataDir
}

/** An empty directory for the child that reads conversations. */
export function controlDir(env: NodeJS.ProcessEnv = process.env): string {
  return join(adapterDataDir(env), 'control')
}

export function loadIdentity(env: NodeJS.ProcessEnv = process.env): AdapterIdentity {
  return loadAdapterIdentity(antigravityPaths(env).identityPath)
}

export function writeConfig(config: AdapterConfig, env: NodeJS.ProcessEnv = process.env): void {
  writeAdapterConfig(antigravityPaths(env), config)
}

export function removeConfig(env: NodeJS.ProcessEnv = process.env): void {
  removeAdapterConfig(antigravityPaths(env))
}

export function removeIdentity(env: NodeJS.ProcessEnv = process.env): void {
  removeAdapterIdentity(antigravityPaths(env))
}
