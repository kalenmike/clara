import type { ClaraHarnessConnection } from '@clara/api-contract'

type HarnessCapabilities = Pick<ClaraHarnessConnection, 'capabilities'>

/** Read one nested capability flag from a paired harness connection. */
function capability(harness: HarnessCapabilities | undefined, path: string): unknown {
  let value: unknown = harness?.capabilities
  for (const key of path.split('.')) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
    value = (value as Record<string, unknown>)[key]
  }
  return value
}

/** The harness reports that it has the capability. */
export function harnessSupports(harness: HarnessCapabilities | undefined, path: string): boolean {
  return capability(harness, path) === true
}

/** The harness reports that it lacks the capability. An unknown one is not lacking. */
export function harnessLacks(harness: HarnessCapabilities | undefined, path: string): boolean {
  return capability(harness, path) === false
}
