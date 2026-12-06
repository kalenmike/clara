/**
 * The official registry URL baked into this build.
 *
 * `CLARA_REGISTRY_URL` is a development and release build override. It is not
 * persisted in the user's config, so a later build can change the default
 * without rewriting an existing host configuration.
 */

import { BAKED_OFFICIAL_REGISTRY_URL } from './generated/official-url.ts'
import { normalizeRegistryBaseUrl } from './url.ts'

export const DEFAULT_REGISTRY_URL = BAKED_OFFICIAL_REGISTRY_URL

/** The official registry source URL for this process. */
export function officialRegistryUrl(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.CLARA_REGISTRY_URL?.trim()
  return configured
    ? normalizeRegistryBaseUrl(configured, 'CLARA_REGISTRY_URL')
    : DEFAULT_REGISTRY_URL
}

/** The registry site root, without the trailing `/v1`. */
export function officialRegistryRootUrl(env: NodeJS.ProcessEnv = process.env): string {
  return officialRegistryUrl(env).replace(/\/v1\/?$/, '')
}
