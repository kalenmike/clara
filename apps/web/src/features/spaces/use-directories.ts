import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/** List folders on a paired harness, starting at its adapter user's home. */
export function useDirectoryList(
  harnessID: string | undefined,
  path: string | undefined,
  enabled = true
) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.directoryList(harnessID, path),
    queryFn: () =>
      client!.directory.list({
        harnessID: harnessID!,
        ...(path ? { path } : {}),
      }),
    enabled: Boolean(client && harnessID && enabled),
    staleTime: 10_000,
  })
}

/** Create one relative folder path under the current host directory. */
export function useCreateDirectory(harnessID: string | undefined) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { parent: string; path: string }) =>
      client!.directory.create({ harnessID: harnessID!, ...input }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.directories })
    },
  })
}
