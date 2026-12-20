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
