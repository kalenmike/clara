import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ClaraCaseThreadRef, ClaraCaseUpdateBody, ClaraCaseView } from '@clara/api-contract'
import type { ClaraCaseCreateInput } from '@clara/api-client'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import {
  addCaseThreads,
  archiveCase,
  caseLogCreateInput,
  caseLogUpdateInput,
  createCase,
  createCaseLog,
  fetchCase,
  fetchCaseList,
  forgetCase,
  removeCase,
  removeCaseLog,
  removeCaseThread,
  storeCaseDetail,
  unarchiveCase,
  updateCase,
  updateCaseLog,
} from './case-actions'

/** Cases for one Space, scoped to the open list or the archive. */
export function useCases(spaceID: string | null, view: ClaraCaseView = 'open', enabled = true) {
  const { client } = useClaraConnection()
  const ready = Boolean(client && spaceID && enabled)
  return useQuery({
    queryKey: queryKeys.cases(spaceID, view),
    queryFn: () => fetchCaseList(client!, { space: spaceID ?? undefined, view }),
    enabled: ready,
    refetchInterval: 15_000,
  })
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

/** Every Case, open or archived, that includes one thread. */
export function useThreadCases(
  spaceID: string | null,
  thread: { readonly id: string; readonly harnessID?: string } | undefined
) {
  const { client } = useClaraConnection()
  const ready = Boolean(client && spaceID && thread?.harnessID)
  const queries = useQueries({
    queries: (['open', 'archived'] as const).map((view) => ({
      queryKey: [
        ...queryKeys.cases(spaceID ?? 'none', view),
        'thread',
        thread?.harnessID ?? '',
        thread?.id ?? '',
      ],
      queryFn: () =>
        fetchCaseList(client!, {
          space: spaceID ?? undefined,
          view,
          harnessID: thread!.harnessID!,
          threadID: thread!.id,
        }),
      enabled: ready,
      refetchInterval: 15_000,
    })),
  })

  return {
    data: queries.flatMap((query) => query.data?.data ?? []),
    isLoading: queries.some((query) => query.isLoading),
    isError: queries.some((query) => query.isError),
  }
}

export function useCreateCase() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: ClaraCaseCreateInput) => createCase(client!, input),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useUpdateCase() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ caseID, ...input }: { readonly caseID: string } & ClaraCaseUpdateBody) =>
      updateCase(client!, caseID, input),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useArchiveCase() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ caseID }: { readonly caseID: string }) => archiveCase(client!, caseID),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useUnarchiveCase() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ caseID }: { readonly caseID: string }) => unarchiveCase(client!, caseID),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useDeleteCase() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ caseID }: { readonly caseID: string }) => removeCase(client!, caseID),
    onSuccess: (_result, { caseID }) => forgetCase(queryClient, caseID),
  })
}

export function useAddCaseThreads() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      caseID,
      threads,
    }: {
      readonly caseID: string
      readonly threads: readonly ClaraCaseThreadRef[]
    }) => addCaseThreads(client!, caseID, threads),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useRemoveCaseThread() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      caseID,
      thread,
    }: {
      readonly caseID: string
      readonly thread: ClaraCaseThreadRef
    }) => removeCaseThread(client!, caseID, thread),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useCreateCaseLog() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      caseID,
      category,
      body,
    }: {
      readonly caseID: string
      readonly category: string
      readonly body: string
    }) => createCaseLog(client!, caseID, caseLogCreateInput(category, body)),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useUpdateCaseLog() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      caseID,
      logID,
      category,
      body,
    }: {
      readonly caseID: string
      readonly logID: string
      readonly category: string
      readonly body: string
    }) => updateCaseLog(client!, caseID, logID, caseLogUpdateInput(category, body)),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}

export function useRemoveCaseLog() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ caseID, logID }: { readonly caseID: string; readonly logID: string }) =>
      removeCaseLog(client!, caseID, logID),
    onSuccess: (detail) => storeCaseDetail(queryClient, detail),
  })
}
