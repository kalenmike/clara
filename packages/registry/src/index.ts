/**
 * `@clara/registry` — the shared registry foundation.
 *
 * Use `readRegistryConfig` for `~/.config/clara/config.json`, then construct a
 * `RegistrySet` from that config. The source client and schema parsers are also
 * exported for tooling that builds or inspects a registry.
 */

export * from './types.ts'
export * from './url.ts'
export * from './defaults.ts'
export * from './release-key.ts'
export * from './config.ts'
export * from './config-store.ts'
export * from './admin.ts'
export * from './schema.ts'
export * from './verify.ts'
export * from './version.ts'
export * from './platform.ts'
export * from './query.ts'
export * from './client.ts'
export * from './resolver.ts'
