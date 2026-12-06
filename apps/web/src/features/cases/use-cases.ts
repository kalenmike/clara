import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type { ClaraCaseStatus } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import {
  closeCase,
  fetchCase,
  fetchCaseList,
  forgetCase,
  recoverCaseFromError,
  refreshCasePlans,
  removeCase,
  requestCasePlanUpdate,
  reopenCase,
  storeCaseDetail,
  updateCaseNotes,
} from './case-actions'
import type { CaseStatusFilter } from './case-presentation'

/** The hub accepts one status per request, so "all" fans out to one query per status. */
export function caseListStatuses(filter: CaseStatusFilter): ClaraCaseStatus[] {
  return filter === 'all' ? ['active', 'draft', 'closed'] : [filter]
}

/**
 * Cases for one Space (or every Space when null). Each status keeps its own
 * cache entry so a status filter can refresh without refetching the others.
 */
export function useCases(spaceID: string | null, status: CaseStatusFilter) {
  const { client } = useClaraConnection()
  const statuses = caseListStatuses(status)
  const queries = useQueries({
    queries: statuses.map((item) => ({
      queryKey: queryKeys.cases(spaceID, item),
      queryFn: () => fetchCaseList(client!, { space: spaceID ?? undefined, status: item }),
      enabled: Boolean(client),
      placeholderData: keepPreviousData,
      refetchInterval: 15_000,
    })),
  })

  const data = queries.flatMap((query) => query.data?.data ?? [])
  const error = queries.find((query) => query.isError)?.error ?? null

  return {
    data: queries.some((query) => query.data !== undefined) ? data : undefined,
    isLoading: queries.some((query) => query.isLoading),
    isFetching: queries.some((query) => query.isFetching),
    isError: queries.some((query) => query.isError),
    error,
    dataUpdatedAt: queries.reduce((latest, query) => Math.max(latest, query.dataUpdatedAt), 0),
    refetch: async () => {
      await Promise.all(queries.map((query) => query.refetch()))
    },
  }
}

export function useCase(caseID: string | undefined) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.case(caseID ?? 'none'),
    queryFn: () => fetchCase(client!, caseID!),
    enabled: Boolean(client && caseID),
    refetchInterval: 20_000,
  })
}

export function useUpdateCaseNotes(caseID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (notes: string) => updateCaseNotes(client!, caseID, notes),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useRefreshCasePlans(caseID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (threadID?: string) => refreshCasePlans(client!, caseID, threadID),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useRequestCasePlanUpdate(caseID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { threadID: string; instruction?: string }) =>
      requestCasePlanUpdate(client!, caseID, input.threadID, input.instruction),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useCloseCase(caseID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => closeCase(client!, caseID),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useReopenCase(caseID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => reopenCase(client!, caseID),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useDeleteCase(caseID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => removeCase(client!, caseID),
    onSuccess: () => forgetCase(queryClient, caseID),
    onError: (error) => recoverCaseFromError(queryClient, caseID, error),
  })
}
