import type { ClaraPermissionRequest } from '@clara/sdk'

/** Map a key to an approval reply. "Always" is ignored when it cannot be remembered. */
export function permissionDecision(
  input: string,
  request: Pick<ClaraPermissionRequest, 'alwaysAvailable'>
): 'once' | 'always' | 'reject' | undefined {
  if (input === '1' || input === 'a') return 'once'
  if (input === '2' || input === 'A') {
    return request.alwaysAvailable === false ? undefined : 'always'
  }
  if (input === '3' || input === 'r') return 'reject'
  return undefined
}
