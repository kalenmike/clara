import type { ClaraThread } from '@clara/api-contract'
import type { CaseRevisionKind } from './store.ts'

type ThreadLike = Pick<ClaraThread, 'metadata'> | { metadata?: Record<string, unknown> }

/** Metadata the hub stamps on every thread it creates for itself. */
const AUTOMATION_METADATA_KEY = 'automation'

/** The nested metadata object that identifies a Case summary thread. */
const CASE_METADATA_KEY = 'clara'

type CaseSummaryMetadata = {
  caseID: string
  revisionKind: CaseRevisionKind
}

export function isAutomationThread(thread: ThreadLike): boolean {
  return thread.metadata?.[AUTOMATION_METADATA_KEY] === true
}

export function caseSummaryMetadata(
  caseID: string,
  revisionKind: CaseRevisionKind
): Record<string, unknown> {
  return {
    [AUTOMATION_METADATA_KEY]: true,
    [CASE_METADATA_KEY]: { caseID, revisionKind },
  }
}

function isCaseSummaryMetadata(
  metadata: Record<string, unknown> | undefined
): metadata is Record<string, unknown> & { clara: CaseSummaryMetadata } {
  if (!metadata || metadata[AUTOMATION_METADATA_KEY] !== true) return false
  const value = metadata[CASE_METADATA_KEY]
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.caseID === 'string' &&
    (record.revisionKind === 'intent' ||
      record.revisionKind === 'current' ||
      record.revisionKind === 'outcome')
  )
}

export function isCaseSummaryThread(thread: ThreadLike): boolean {
  return isCaseSummaryMetadata(thread.metadata)
}
