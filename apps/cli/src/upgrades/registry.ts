import { findRegistrySource, type RegistrySource } from '@clara/registry'
import {
  readCliRegistryConfig,
  registrySourceForUpdate,
  resolutionRegistryConfig,
} from '../registry/config.ts'

/** Validate an explicit `--registry` selection before a command does any work. */
export function assertRegistrySelection(registryId: string | undefined): void {
  if (registryId) registrySourceForUpdate(readCliRegistryConfig(), registryId)
}

/** Resolve one configured source with the baked/overridden official settings. */
function configuredRegistrySource(id: string): RegistrySource | undefined {
  return findRegistrySource(resolutionRegistryConfig(), id)
}

/** Resolve a core source; non-official sources must provide a signing key. */
export function coreSourceForCandidate(sourceId: string): RegistrySource {
  const source = configuredRegistrySource(sourceId)
  if (!source) throw new Error(`Registry source "${sourceId}" is not configured.`)
  // Official verification falls back to the release key baked into the build;
  // a checkout without that key still lets checkForUpdate report the failure.
  if (!source.publicKey && sourceId !== 'official') {
    throw new Error(
      `Registry source "${sourceId}" has no signing key configured. ` +
        'Run `pnpm task release test` for the dev source or configure its public key.'
    )
  }
  return source
}

export function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
