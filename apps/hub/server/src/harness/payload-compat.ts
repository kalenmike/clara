/**
 * Compatibility shims for harness protocol 1 payloads.
 *
 * The spaces release renamed the adapter's location and session fields:
 * `location.project` became `location.harnessProject`, a session's `projectID`
 * became `harnessProjectID`, and the old `location.workspaceID` is gone. A
 * protocol 1 adapter still sends the old shape, so the hub normalizes it at the
 * boundary before the strict Clara DTOs run. Every helper is pure and returns a
 * shallow copy; the caller's value is never mutated.
 */

type PayloadRecord = Record<string, unknown>

/** Copy a legacy `project` record to `harnessProject`; the new field wins. */
export function normalizeHarnessLocation(value: unknown): unknown {
  if (!isRecord(value)) return value
  if (value.harnessProject !== undefined) return value
  if (!isRecord(value.project)) return value
  return { ...value, harnessProject: value.project }
}

/** Rename `projectID` and drop `workspaceID` from a legacy session record. */
export function normalizeHarnessSession(value: unknown): unknown {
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

  return next
}

/** Normalize every session in a list envelope while keeping the envelope. */
export function normalizeHarnessSessionsResponse(value: unknown): unknown {
  if (!isRecord(value) || !Array.isArray(value.data)) return value
  return { ...value, data: value.data.map(normalizeHarnessSession) }
}

function isRecord(value: unknown): value is PayloadRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
