import type { ClaraCaseStatus } from '@clara/api-contract'

/**
 * The Cases list status filter. An empty selection means every status, which is
 * also how a full selection is stored so "all" has exactly one representation.
 */
export type CaseStatusFilter = readonly ClaraCaseStatus[]

/** Canonical order for filters, query fan-out, and labels. */
export const CASE_STATUS_ORDER: readonly ClaraCaseStatus[] = ['active', 'draft', 'closed']

export function isCaseStatus(value: unknown): value is ClaraCaseStatus {
  return typeof value === 'string' && (CASE_STATUS_ORDER as readonly string[]).includes(value)
}

/**
 * Keep only known statuses in canonical order. A full selection collapses to an
 * empty array, the single representation of "all statuses".
 */
export function normalizeCaseStatusFilter(value: unknown): ClaraCaseStatus[] {
  if (!Array.isArray(value)) return []
  const selected = new Set(value.filter(isCaseStatus))
  const ordered = CASE_STATUS_ORDER.filter((status) => selected.has(status))
  return ordered.length === CASE_STATUS_ORDER.length ? [] : ordered
}

/** An empty filter, or one that names every status, means all statuses. */
export function isAllCaseStatuses(filter: CaseStatusFilter): boolean {
  return filter.length === 0 || CASE_STATUS_ORDER.every((status) => filter.includes(status))
}

export function hasCaseStatus(filter: CaseStatusFilter, status: ClaraCaseStatus): boolean {
  return isAllCaseStatuses(filter) || filter.includes(status)
}

/**
 * Toggle one status in the filter. Deselecting from "all" leaves the complement;
 * selecting the third status collapses back to "all".
 */
export function toggleCaseStatus(
  filter: CaseStatusFilter,
  status: ClaraCaseStatus
): ClaraCaseStatus[] {
  if (isAllCaseStatuses(filter)) {
    return CASE_STATUS_ORDER.filter((item) => item !== status)
  }
  const next = filter.includes(status)
    ? filter.filter((item) => item !== status)
    : [...filter, status]
  return normalizeCaseStatusFilter(next)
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

/** The status options shown in the filter menu, without an "all" entry. */
export const CASE_STATUS_OPTIONS: readonly { value: ClaraCaseStatus; label: string }[] =
  CASE_STATUS_ORDER.map((value) => ({ value, label: caseStatusLabel(value) }))

export function caseStatusFilterLabel(filter: CaseStatusFilter): string {
  if (isAllCaseStatuses(filter)) return 'All statuses'
  return normalizeCaseStatusFilter(filter).map(caseStatusLabel).join(', ')
}
