/**
 * Compatibility shims for harness protocol 1 payloads.
 *
 * The spaces release renamed the adapter's location and thread fields:
 * `location.project` became `location.harnessProject`, a thread's `projectID`
 * became `harnessProjectID`, and the old `location.workspaceID` is gone. The
 * thread release renamed a fork's `sessionID` to `threadID`. An older adapter
 * still sends the old shape, so the hub normalizes it at the boundary before the
 * strict Clara DTOs run. Every helper is pure and returns a shallow copy; the
 * caller's value is never mutated.
 */

type PayloadRecord = Record<string, unknown>

/** Copy a legacy `project` record to `harnessProject`; the new field wins. */
export function normalizeHarnessLocation(value: unknown): unknown {
  if (!isRecord(value)) return value
  if (value.harnessProject !== undefined) return value
  if (!isRecord(value.project)) return value
  return { ...value, harnessProject: value.project }
}

/** Rename `projectID` and drop `workspaceID` from a legacy thread record. */
export function normalizeHarnessThread(value: unknown): unknown {
  if (!isRecord(value)) return value

  const next: PayloadRecord = { ...value }
  if (next.harnessProjectID === undefined && typeof next.projectID === 'string') {
    next.harnessProjectID = next.projectID
  }
  if (next.harnessProjectID !== undefined && 'projectID' in next) {
    delete next.projectID
  }

  if (isRecord(next.location)) {
    const location: PayloadRecord = { ...next.location }
    delete location.workspaceID
    next.location = location
  }

  if (isRecord(next.fork)) {
    const fork: PayloadRecord = { ...next.fork }
    if (fork.threadID === undefined && typeof fork.sessionID === 'string') {
      fork.threadID = fork.sessionID
    }
    if (fork.threadID !== undefined) delete fork.sessionID
    next.fork = fork
  }

  return next
}

/** Normalize every thread in a list envelope while keeping the envelope. */
export function normalizeHarnessThreadsResponse(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.data)) return value
  return { ...value, data: value.data.map(normalizeHarnessThread) }
}

function isRecord(value: unknown): value is PayloadRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
