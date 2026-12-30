import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ClaraHubThreadResumeSettings } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/** The hub-wide restart choice. An older hub has no route, so the query fails. */
export function useThreadResumeSettings() {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.threadResumeSettings,
    queryFn: ({ signal }) => client!.threadResume.settings({ signal }),
    enabled: Boolean(client),
  })
}

export function useUpdateThreadResumeSettings() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (settings: ClaraHubThreadResumeSettings) =>
      client!.threadResume.updateSettings(settings),
    onSuccess: (settings) => queryClient.setQueryData(queryKeys.threadResumeSettings, settings),
  })
}
