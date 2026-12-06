import type {
  ClaraCaseCompletion,
  ClaraCaseDetail,
  ClaraCaseRevision,
  ClaraCaseRevisionKind,
  ClaraCaseStatus,
  ClaraCaseSummary,
  ClaraCaseThread,
} from '@clara/api-contract'

/** The Cases list filter: a concrete lifecycle status or every status. */
export type CaseStatusFilter = ClaraCaseStatus | 'all'

/** Activity opens on the hub's active Cases, matching the service default. */
export const DEFAULT_CASE_STATUS_FILTER: CaseStatusFilter = 'active'

export const CASE_STATUS_FILTERS: readonly { value: CaseStatusFilter; label: string }[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'active', label: 'Active' },
  { value: 'draft', label: 'Draft' },
  { value: 'closed', label: 'Closed' },
]

const STATUS_ORDER: Record<ClaraCaseStatus, number> = {
  active: 0,
  draft: 1,
  closed: 2,
}

/** Active Cases first, then drafts, then closed Cases; newest first within a status. */
export function sortCases(cases: readonly ClaraCaseSummary[]): ClaraCaseSummary[] {
  return [...cases].sort(
    (left, right) =>
      STATUS_ORDER[left.status] - STATUS_ORDER[right.status] ||
      right.updatedAt - left.updatedAt ||
      left.title.localeCompare(right.title)
  )
}

export function caseStatusLabel(status: ClaraCaseStatus): string {
  switch (status) {
    case 'active':
      return 'Active'
    case 'draft':
      return 'Draft'
    case 'closed':
      return 'Closed'
  }
}

/**
 * The hub omits `rate` when a Case has no plan. Render that as "No plan" rather
 * than 0%, which would claim the plan is empty and complete at the same time.
 */
export function completionLabel(completion: ClaraCaseCompletion): string {
  if (completion.rate === undefined || !Number.isFinite(completion.rate)) return 'No plan'
  return `${Math.round(completion.rate * 100)}%`
}

/** The `completed/total` detail when the hub reports plan items. */
export function completionCount(completion: ClaraCaseCompletion): string {
  return completion.total > 0 ? `${completion.completed}/${completion.total}` : ''
}

export function completionTitle(completion: ClaraCaseCompletion): string {
  if (completion.rate === undefined) return 'No plan'
  return `${completion.completed} of ${completion.total} plan items complete`
}

export function caseDetailPath(caseID: string): string {
  return `/activity/cases/${encodeURIComponent(caseID)}`
}

/** A linked thread opens in Chat under the Case's Space. */
export function caseThreadPath(spaceID: string | undefined, threadID: string): string | null {
  const space = spaceID?.trim()
  if (!space) return null
  return `/s/${encodeURIComponent(space)}/t/${encodeURIComponent(threadID)}`
}

/**
 * The newest validated revision for a summary kind. Rejected responses keep
 * their raw text for the revision timeline, but never become a Case summary.
 */
export function latestRevision(
  revisions: readonly ClaraCaseRevision[],
  kind: ClaraCaseRevisionKind
): ClaraCaseRevision | undefined {
  let latest: ClaraCaseRevision | undefined
  for (const revision of revisions) {
    if (revision.kind !== kind || revision.state !== 'applied') continue
    if (!latest || revision.createdAt > latest.createdAt) latest = revision
  }
  return latest
}

/**
 * The three summary blocks the Case page renders. Each value is hub-provided:
 * the summary fields on the Case win, then the newest matching revision.
 */
export function caseSummarySections(detail: ClaraCaseDetail): {
  intent?: string
  current?: string
  outcome?: string
} {
  const intent = latestRevision(detail.revisions, 'intent')
  const current = latestRevision(detail.revisions, 'current')
  const outcome = latestRevision(detail.revisions, 'outcome')
  return {
    intent: firstText(detail.case.intentSummary, intent?.intent, intent?.summary),
    current: firstText(detail.case.summary, current?.summary),
    outcome: firstText(detail.case.outcomeSummary, outcome?.outcome, outcome?.summary),
  }
}

export function revisionKindLabel(kind: ClaraCaseRevisionKind): string {
  switch (kind) {
    case 'intent':
      return 'Intent'
    case 'current':
      return 'Current'
    case 'outcome':
      return 'Outcome'
  }
}

/** The most specific hub-provided body for one revision row. */
export function revisionBody(revision: ClaraCaseRevision): string {
  if (revision.kind === 'intent') return revision.intent ?? revision.summary
  if (revision.kind === 'outcome') return revision.outcome ?? revision.summary
  return revision.summary
}

export function casePrimaryThread(
  threads: readonly ClaraCaseThread[]
): ClaraCaseThread | undefined {
  return threads.find((thread) => thread.role === 'root')
}

export function caseSubthreads(threads: readonly ClaraCaseThread[]): ClaraCaseThread[] {
  return threads.filter((thread) => thread.role !== 'root')
}

/** Failures the hub attached to lifecycle steps, ready to show with the rest of the Case. */
export function caseStepErrors(
  steps: readonly { step: string; error?: string }[]
): Array<{ step: string; error: string }> {
  return steps.flatMap((step) => (step.error ? [{ step: step.step, error: step.error }] : []))
}

/** Empty-state copy points at the hub panel, where Case management is enabled. */
export function caseEmptyDescription(hasSpaces: boolean): string {
  return hasSpaces
    ? 'Cases appear when Case management is enabled in the hub panel and a primary thread is created. Try another Space or status filter.'
    : 'Create a Space and Project, then enable Case management in the hub panel before Cases can appear.'
}

export function caseDeleteWarning(title: string, threadCount: number): string {
  const label = title.trim() ? `"${title.trim()}"` : 'this Case'
  const linked =
    threadCount > 1
      ? `all ${threadCount} linked threads`
      : threadCount === 1
        ? 'its linked thread'
        : 'every linked thread'
  return `Deleting ${label} deletes the Case and ${linked}. All linked threads are deleted. This cannot be undone.`
}

function firstText(...values: Array<string | undefined>): string | undefined {
  return values.find((value): value is string => Boolean(value?.trim()))
}
