import {
  adapterPaths,
  loadIdentity as loadAdapterIdentity,
  readAdapterConfig,
  removeAdapterConfig,
  removeIdentity as removeAdapterIdentity,
  writeAdapterConfig,
} from '@clara/adapter-runtime'
import type { AdapterConfig as GenericAdapterConfig, AdapterIdentity } from '@clara/adapter-runtime'

export type OpenCodeConfig = {
  /** Primary OpenCode server URL. Omitted when the adapter runs its own server. */
  url?: string
  username?: string
  password?: string
  /**
   * OpenCode CLI used to start a local `opencode serve` when no primary server
   * is configured, or as a fallback when the primary server is unreachable.
   */
  opencodePath?: string
  /** True when `url` came from OpenCode's local background service registration. */
  localService?: boolean
}

export type AdapterConfig = GenericAdapterConfig<{ opencode: OpenCodeConfig }>

export function openCodePaths(env: NodeJS.ProcessEnv = process.env) {
  return adapterPaths('opencode', env)
}

export function adapterConfigPath(env: NodeJS.ProcessEnv = process.env): string {
  return openCodePaths(env).configPath
}

export function adapterLogPath(env: NodeJS.ProcessEnv = process.env): string {
  return openCodePaths(env).logPath
}

export function loadIdentity(env: NodeJS.ProcessEnv = process.env): AdapterIdentity {
  return loadAdapterIdentity(openCodePaths(env).identityPath)
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): AdapterConfig | undefined {
  return readAdapterConfig<{ opencode: OpenCodeConfig }>(openCodePaths(env))
}

export function writeConfig(config: AdapterConfig, env: NodeJS.ProcessEnv = process.env): void {
  writeAdapterConfig(openCodePaths(env), config)
}

export function removeConfig(env: NodeJS.ProcessEnv = process.env): void {
  removeAdapterConfig(openCodePaths(env))
}

export function removeIdentity(env: NodeJS.ProcessEnv = process.env): void {
  removeAdapterIdentity(openCodePaths(env))
}
