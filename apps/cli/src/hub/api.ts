import { resolveHubClient, type HubClientResolution } from './client.ts'

export type HubApiClient = Extract<HubClientResolution, { status: 'ready' }>

/**
 * Resolve the hub API client for commands that require a running hub. Once a
 * hub endpoint is resolved, callers use the API instead of local fallback.
 */
export function requireHubClient(
  options: Parameters<typeof resolveHubClient>[0] = {}
): HubApiClient {
  const hub = resolveHubClient(options)
  if (hub.status === 'ready') return hub
  if (hub.status === 'not-running') {
    throw new Error('The hub is not running. Start it with `clara start hub`, then try again.')
  }
  throw new Error(hub.message)
}

/**
 * Use the hub API when one is live, unless this process is a host-action child
 * of the hub or the caller explicitly needs the local bootstrap path.
 *
 * A resolved hub that cannot answer is reported instead of silently falling
 * back to local state; only a definitively absent hub returns undefined.
 */
export function optionalHubClient(
  options: Parameters<typeof resolveHubClient>[0] = {}
): HubApiClient | undefined {
  const env = options.env ?? process.env
  if (env.CLARA_HOST_ACTION_LOCAL === '1') return undefined
  const hub = resolveHubClient(options)
  if (hub.status === 'ready') return hub
  if (hub.status === 'unavailable') throw new Error(hub.message)
  return undefined
}
