import { resolveHostIDs } from '@clara/shared-types'
import { ApiRequestError, type ApiDependencies } from './context.ts'

/** Every paired adapter on the device with this key. */
function hostHarnessIDs(deps: ApiDependencies, hostID: string): string[] {
  const hosts = hostIDs(deps)
  return [...hosts].flatMap(([harnessID, host]) => (host === hostID ? [harnessID] : []))
}

export function requireHost(deps: ApiDependencies, hostID: string): string[] {
  const harnessIDs = hostHarnessIDs(deps, hostID)
  if (harnessIDs.length === 0) {
    throw new ApiRequestError(404, 'device_missing', 'That device is no longer paired')
  }
  return harnessIDs
}

/** The adapters sharing a device with this one, itself included. */
export function deviceHarnessIDs(deps: ApiDependencies, harnessID: string): string[] {
  const host = hostIDs(deps).get(harnessID)
  return host ? hostHarnessIDs(deps, host) : [harnessID]
}

/** The device key of every paired adapter. */
export function hostIDs(deps: ApiDependencies): Map<string, string> {
  return resolveHostIDs(
    deps.harness.list().map(({ harnessId, host }) => ({ id: harnessId, ...(host ? { host } : {}) }))
  )
}
