import type {
  ClaraCaseActor,
  ClaraCaseDetail,
  ClaraCaseLog,
  ClaraCaseSummary,
  ClaraCaseThread,
  ClaraCaseThreadRef,
  ClaraCaseView,
} from '@clara/api-contract'

/** Cases open on active work by default; the archive is its own view. */
export const DEFAULT_CASE_VIEW: ClaraCaseView = 'open'

/** Suggested log categories; categories already used by a Case are appended. */
export const CASE_LOG_CATEGORY_SUGGESTIONS = [
  'Summary',
  'Update',
  'Decision',
  'Open question',
  'Next step',
] as const

/** Newest activity first; names break ties. */
export function sortCases(cases: readonly ClaraCaseSummary[]): ClaraCaseSummary[] {
  return [...cases].sort(
    (left, right) => right.updatedAt - left.updatedAt || left.name.localeCompare(right.name)
  )
}

export function caseDetailPath(caseID: string): string {
  return `/activity/cases/${encodeURIComponent(caseID)}`
}

/** A linked thread opens in Chat under the Case's Space. */
export function caseThreadPath(
  spaceID: string | undefined,
  threadID: string | undefined
): string | null {
  const space = spaceID?.trim()
  const thread = threadID?.trim()
  if (!space || !thread) return null
  return `/s/${encodeURIComponent(space)}/t/${encodeURIComponent(thread)}`
}

export function threadRefKey(ref: Pick<ClaraCaseThreadRef, 'harnessID' | 'threadID'>): string {
  return `${ref.harnessID}\u0000${ref.threadID}`
}

/** Whether one Case contains a thread, directly or through an explicit ancestor. */
export function caseContainsThread(
  detail: Pick<ClaraCaseDetail, 'threads'>,
  thread: { readonly threadID: string; readonly harnessID?: string }
): boolean {
  return detail.threads.some(
    (item) =>
      item.threadID === thread.threadID &&
      (!thread.harnessID || item.harnessID === thread.harnessID)
  )
}

export type CaseThreadGroup = {
  /** An explicitly linked thread, or an orphan inherited row if the hub sent one. */
  root: ClaraCaseThread
  /** Threads included automatically through this root. */
  descendants: ClaraCaseThread[]
}

/**
 * Explicit links are the roots; inherited threads sit under the explicit
 * ancestor the hub named in `inheritedFrom`. Every returned thread appears once.
 */
export function groupCaseThreads(threads: readonly ClaraCaseThread[]): CaseThreadGroup[] {
  const groups: CaseThreadGroup[] = []
  const byKey = new Map<string, CaseThreadGroup>()
  for (const thread of threads) {
    if (!thread.explicit) continue
    const group: CaseThreadGroup = { root: thread, descendants: [] }
    groups.push(group)
    byKey.set(threadRefKey(thread), group)
  }
  const orphans: CaseThreadGroup[] = []
  for (const thread of threads) {
    if (thread.explicit) continue
    const target = thread.inheritedFrom ? byKey.get(threadRefKey(thread.inheritedFrom)) : undefined
    if (target) target.descendants.push(thread)
    else orphans.push({ root: thread, descendants: [] })
  }
  return [...groups, ...orphans]
}

/** Suggested categories first, then distinct categories already used by logs. */
export function caseLogCategories(logs: readonly Pick<ClaraCaseLog, 'category'>[]): string[] {
  const categories: string[] = [...CASE_LOG_CATEGORY_SUGGESTIONS]
  const seen = new Set(categories.map((category) => category.toLowerCase()))
  for (const log of logs) {
    const category = log.category.trim()
    if (!category) continue
    const key = category.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    categories.push(category)
  }
  return categories
}

/** Author label that distinguishes human owners from agent entries. */
export function caseActorLabel(actor: ClaraCaseActor): string {
  const kind = actor.kind === 'agent' ? 'Agent' : 'Human'
  const name = actor.name.trim()
  return name ? `${kind} · ${name}` : kind
}

export function caseLogSourceLabel(log: ClaraCaseLog): string | undefined {
  const source = log.sourceThread
  if (!source) return undefined
  return source.title?.trim() || source.threadID
}

export function linkedThreadCountLabel(count: number): string {
  return count === 1 ? '1 linked thread' : `${count} linked threads`
}

export function caseEmptyTitle(hasSpace: boolean, view: ClaraCaseView = 'open'): string {
  if (!hasSpace) return 'No Space selected'
  return view === 'archived' ? 'No archived Cases' : 'No Cases yet'
}

export function caseEmptyDescription(hasSpace: boolean, view: ClaraCaseView = 'open'): string {
  if (!hasSpace) return 'Choose a Space from the sidebar to see and create its Cases.'
  if (view === 'archived')
    return 'Archived Cases appear here. Restore one to make it editable again.'
  return 'Create a Case to collect related threads and logs in this Space.'
}

export function caseDeleteNotice(name: string): string {
  const label = name.trim() ? `"${name.trim()}"` : 'this Case'
  return `Deleting ${label} removes the Case and its logs. Linked threads are never modified or deleted. This cannot be undone.`
}

export function caseArchiveNotice(name: string): string {
  const label = name.trim() ? `"${name.trim()}"` : 'this Case'
  return `Archiving ${label} makes it read-only and moves it to Archived. Linked threads are never modified. You can restore it at any time.`
}

export function caseThreadRemoveWarning(title: string): string {
  const label = title.trim() ? `"${title.trim()}"` : 'this thread'
  return `Removing ${label} removes its direct link to this Case. Descendants included only through it will no longer appear here. The threads themselves are not modified.`
}
