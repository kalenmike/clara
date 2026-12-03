import type { ClaraHarnessConnection } from '@clara/api-contract'

/** Read one nested capability flag from a paired harness connection. */
export function harnessSupports(
  harness: Pick<ClaraHarnessConnection, 'capabilities'> | undefined,
  path: string
): boolean {
  if (!harness) return false
  let value: unknown = harness.capabilities
  for (const key of path.split('.')) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    value = (value as Record<string, unknown>)[key]
  }
  return value === true
}
