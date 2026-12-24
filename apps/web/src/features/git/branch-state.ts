import type { ClaraVcsSummary } from '@clara/api-contract'
import { formatCount } from '@/lib/format'

export type BranchState = {
  /** `landed` has nothing outside the base branch; `pending` still does. */
  kind: 'landed' | 'pending' | 'unknown'
  label?: string
}

/** The checked-out branch, or the commit a detached HEAD points at. */
export function branchHeadLabel(summary: ClaraVcsSummary): string {
  const { current, detached } = summary.branch
  if (current) return current
  return detached ? `detached @${detached}` : 'no branch'
}

/**
 * Whether the work in a directory is already in its base branch. Anything the
 * harness could not read stays unknown, so a check never overstates the state.
 */
export function branchState(summary: ClaraVcsSummary): BranchState {
  const { ahead, branch, changedFiles, dirty } = summary
  const base = summary.base?.name ?? branch.default
  const onBase = Boolean(branch.current) && branch.current === base

  const pending: string[] = []
  if (dirty) pending.push(changedFiles ? `${formatCount(changedFiles)} changed` : 'Uncommitted')
  if (ahead) pending.push(`${formatCount(ahead)} ${ahead === 1 ? 'commit' : 'commits'}`)
  if (pending.length > 0) return { kind: 'pending', label: pending.join(' · ') }

  // A harness may report no base for the base branch itself.
  const nothingAhead = ahead === 0 || (ahead === null && onBase)
  if (dirty === false && nothingAhead) {
    return { kind: 'landed', label: base && !onBase ? `In ${base}` : 'Clean' }
  }

  return { kind: 'unknown' }
}
