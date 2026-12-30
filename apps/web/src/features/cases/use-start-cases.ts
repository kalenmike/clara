import { useMemo } from 'react'
import type { ClaraCaseSummary, ClaraSpace } from '@clara/api-contract'
import { RECENT_START_LIMIT } from '@/features/start/recent-limit'
import { sortCases } from './case-presentation'
import { useCases } from './use-cases'

/** The newest open Cases for the start-view card, newest update first. */
export function selectRecentStartCases(cases: readonly ClaraCaseSummary[]): ClaraCaseSummary[] {
  return sortCases(cases).slice(0, RECENT_START_LIMIT)
}

export function useStartCases(space: ClaraSpace | null) {
  const casesQuery = useCases(space?.id ?? null, 'open', Boolean(space))
  const cases = useMemo(
    () => selectRecentStartCases(casesQuery.data?.data ?? []),
    [casesQuery.data]
  )
  return { cases }
}
