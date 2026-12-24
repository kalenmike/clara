import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ClaraAvailableProject, ClaraSpace } from '@clara/api-contract'
import type {
  ClaraProjectDeleteInput,
  ClaraProjectCreateInput,
  ClaraProjectMergeInput,
  ClaraProjectMoveInput,
  ClaraProjectRelinkInput,
  ClaraProjectUpdateInput,
  ClaraSpaceDeleteInput,
  ClaraSpaceUpdateInput,
} from '@clara/api-client'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

export function useSpaces() {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.spaces,
    queryFn: () => client!.space.list(),
    enabled: Boolean(client),
    staleTime: 30_000,
  })
}

export function useArchivedSpaces() {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.archivedSpaces,
    queryFn: () => client!.space.list({ archived: true }),
    enabled: Boolean(client),
    staleTime: 30_000,
  })
}

export function useHarnesses() {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.harnesses,
    queryFn: () => client!.harness.list(),
    enabled: Boolean(client),
    staleTime: 30_000,
    // A newly paired harness must start streaming without a page reload.
    refetchInterval: 30_000,
  })
}

/** Folders the device's harnesses already know, one entry per path. */
export function useAvailableFolders(
  spaceID: string,
  harnessIDs: readonly string[]
): ClaraAvailableProject[] {
  const { client } = useClaraConnection()
  return useQueries({
    queries: harnessIDs.map((harnessID) => ({
      queryKey: queryKeys.spaceAvailable(spaceID, harnessID),
      queryFn: () => client!.space.available({ spaceID, harnessID }),
      enabled: Boolean(client),
      staleTime: 15_000,
    })),
    combine: (results) => {
      const folders = new Map<string, ClaraAvailableProject>()
      for (const folder of results.flatMap((result) => result.data ?? [])) {
        if (!folders.has(folder.canonical)) folders.set(folder.canonical, folder)
      }
      return [...folders.values()]
    },
  })
}

export function useSpace(spaceID: string | null | undefined) {
  const active = useSpaces()
  const archived = useArchivedSpaces()
  return {
    space: findSpace(active.data, spaceID) ?? findSpace(archived.data, spaceID),
    isLoading: active.isLoading || archived.isLoading,
  }
}

export function findSpace(
  spaces: readonly ClaraSpace[] | undefined,
  spaceID: string | null | undefined
): ClaraSpace | null {
  if (!spaceID) return null
  return spaces?.find((item) => item.id === spaceID) ?? null
}

function useInvalidateSpaces() {
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.spaces })
    void queryClient.invalidateQueries({ queryKey: queryKeys.archivedSpaces })
    void queryClient.invalidateQueries({ queryKey: ['threads'] })
    void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
    void queryClient.invalidateQueries({ queryKey: ['space-stats'] })
    void queryClient.invalidateQueries({ queryKey: ['git'] })
    void queryClient.invalidateQueries({ queryKey: queryKeys.casesRoot })
  }
}

export function useCreateSpace() {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (input: {
      name?: string
      icon?: Record<string, unknown>
      startupScript?: string
    }) => client!.space.create(input),
    onSuccess: invalidate,
  })
}

export function useUpdateSpace(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (patch: Omit<ClaraSpaceUpdateInput, 'spaceID'>) =>
      client!.space.update({ spaceID, ...patch }),
    onSuccess: invalidate,
  })
}

export function useArchiveSpace(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (archived: boolean) =>
      archived ? client!.space.archive({ spaceID }) : client!.space.unarchive({ spaceID }),
    onSuccess: invalidate,
  })
}

export function useDeleteSpace(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (mode: NonNullable<ClaraSpaceDeleteInput['mode']> = 'propagate') =>
      client!.space.remove({ spaceID, mode }),
    onSuccess: invalidate,
  })
}

type AddProjectInput = {
  hostID: string
} & Pick<ClaraProjectCreateInput, 'directory' | 'label' | 'projectID' | 'separate'>

export function useAddProject(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (input: AddProjectInput) => client!.space.project.add({ spaceID, ...input }),
    onSuccess: invalidate,
  })
}

export function useUpdateProject(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (input: Omit<ClaraProjectUpdateInput, 'spaceID'>) =>
      client!.space.project.update({ spaceID, ...input }),
    onSuccess: invalidate,
  })
}

export function useMergeProjects(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (input: Omit<ClaraProjectMergeInput, 'spaceID'>) =>
      client!.space.project.merge({ spaceID, ...input }),
    onSuccess: invalidate,
  })
}

export function useMoveProject(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (input: Omit<ClaraProjectMoveInput, 'spaceID'>) =>
      client!.space.project.move({ spaceID, ...input }),
    onSuccess: invalidate,
  })
}

export function useRelinkProject(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (input: Omit<ClaraProjectRelinkInput, 'spaceID'>) =>
      client!.space.project.relink({ spaceID, ...input }),
    onSuccess: invalidate,
  })
}

export function useAddSpaceDevice(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (hostID: string) => client!.space.device.add({ spaceID, hostID }),
    onSuccess: invalidate,
  })
}

export function useRemoveSpaceDevice(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (hostID: string) => client!.space.device.remove({ spaceID, hostID }),
    onSuccess: invalidate,
  })
}

export function useRemoveProject(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (input: Omit<ClaraProjectDeleteInput, 'spaceID'>) =>
      client!.space.project.remove({ spaceID, ...input }),
    onSuccess: invalidate,
  })
}

export function useRemoveProjectDevice(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: (input: { projectID: string; hostID: string }) =>
      client!.space.project.removeDevice({ spaceID, ...input }),
    onSuccess: invalidate,
  })
}

export function useSyncSpace(spaceID: string) {
  const { client } = useClaraConnection()
  const invalidate = useInvalidateSpaces()
  return useMutation({
    mutationFn: () => client!.space.sync({ spaceID }),
    onSuccess: invalidate,
  })
}
