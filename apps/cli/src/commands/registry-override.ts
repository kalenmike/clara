import { normalizeRegistryBaseUrl } from '@clara/registry'
import { bakedReleasePublicKey, readCliRegistryConfig } from '../registry/config.ts'

/** Treat a one-off base URL as official when it names the configured source. */
export function overrideSource(baseUrl: string) {
  const url = normalizeRegistryBaseUrl(baseUrl, '--base-url')
  const official = readCliRegistryConfig().registries.official
  const isOfficial = official?.url === url
  const publicKey = isOfficial ? (official.publicKey ?? bakedReleasePublicKey()) : undefined
  return {
    id: isOfficial ? 'official' : 'override',
    url,
    priority: isOfficial ? (official?.priority ?? 100) : 1_000,
    trusted: true,
    enabled: true,
    ...(publicKey ? { publicKey } : {}),
  }
}
