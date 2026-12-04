import { useQueries } from '@tanstack/react-query'
import type { ClaraSessionsHarnessStatus } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

export type SpacePresenceAnswer = {
  hasSessions: boolean
  harnesses: ReadonlyArray<ClaraSessionsHarnessStatus>
}

export type PresenceQueryResult = {
  data?: SpacePresenceAnswer
  isError: boolean
  isPending: boolean
}

export type SpacePresence = {
  hasSessions: Map<string, boolean>
  /** Spaces with at least one linked harness that failed or was offline. */
  incomplete: Set<string>
  pending: boolean
  /** True only when no project lookup answered, so partials never look fatal. */
  failed: boolean
}

/**
 * Combine one lookup per space. A lookup that answered with some harnesses
 * down still counts as answered: it is incomplete, not failed, and keeps the
 * space visible instead of implying it is empty.
 */
export function combineSpacePresence(
  spaceIDs: string[],
  results: ReadonlyArray<PresenceQueryResult>
): SpacePresence {
  const hasSessions = new Map<string, boolean>()
  const incomplete = new Set<string>()
  results.forEach((result, index) => {
    if (result.data === undefined) return
    const spaceID = spaceIDs[index]
    hasSessions.set(spaceID, result.data.hasSessions)
    if (result.data.harnesses.some((harness) => !harness.ok)) incomplete.add(spaceID)
  })
  const answered = results.some((result) => result.data !== undefined)
  return {
    hasSessions,
    incomplete,
    pending: results.some((result) => result.isPending),
    failed: results.length > 0 && !answered && results.every((result) => result.isError),
  }
}

/**
 * Whether each space has at least one session. A limit of one keeps the
 * lookup cheap enough to run for every space in the switcher.
 */
export function useSpaceSessionPresence(spaceIDs: string[], enabled = true) {
  const { client } = useClaraConnection()

  return useQueries({
    queries: spaceIDs.map((spaceID) => ({
      queryKey: queryKeys.spacePresence(spaceID),
      queryFn: async (): Promise<SpacePresenceAnswer> => {
        const response = await client!.session.list({ space: spaceID, limit: 1 })
        return { hasSessions: response.data.length > 0, harnesses: response.harnesses ?? [] }
      },
      enabled: Boolean(client) && enabled,
      staleTime: 30_000,
      retry: 1,
    })),
    combine: (results) => combineSpacePresence(spaceIDs, results),
  })
}
