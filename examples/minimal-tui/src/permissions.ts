import type { ClaraPermissionRequest } from '@clara/sdk'
import { write } from './render.ts'

export type PermissionDecision = 'once' | 'always' | 'reject'

export type PermissionCommand = {
  decision: PermissionDecision
  requestID: string
}

/** Pending requests keyed by the request id the hub uses to reply. */
export type PendingPermissions = Map<string, ClaraPermissionRequest>

/** Announce a new request without blocking the event stream on input. */
export function announcePermission(request: ClaraPermissionRequest): void {
  const resources = request.resources.length > 0 ? ` ${request.resources.join(' ')}` : ''
  write(`permission ${request.id}: ${request.action}${resources}`)
  write(`  /allow ${request.id}  /always ${request.id}  /reject ${request.id}`)
}

export function formatPending(pending: ReadonlyMap<string, ClaraPermissionRequest>): string[] {
  if (pending.size === 0) return ['No pending permission requests.']
  const lines = ['Pending permission requests:']
  for (const request of pending.values()) {
    const resources = request.resources.length > 0 ? ` ${request.resources.join(' ')}` : ''
    lines.push(`  ${request.id}: ${request.action}${resources}`)
  }
  return lines
}

/** Parse `/allow|/always|/reject <id>`; an empty id is reported by the caller. */
export function parsePermissionCommand(line: string): PermissionCommand | null {
  const match = /^\/(allow|always|reject)(?:\s+(\S+))?$/.exec(line)
  if (!match) return null
  const word = match[1]
  const decision: PermissionDecision =
    word === 'allow' ? 'once' : word === 'always' ? 'always' : 'reject'
  return { decision, requestID: match[2] ?? '' }
}
