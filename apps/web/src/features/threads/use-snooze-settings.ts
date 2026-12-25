import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ClaraHubSnoozeSettings } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/** The hub-wide snooze length. An older hub has no route, so the query fails. */
export function useSnoozeSettings() {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.snoozeSettings,
    queryFn: ({ signal }) => client!.snooze.settings({ signal }),
    enabled: Boolean(client),
  })
}

export function useUpdateSnoozeSettings() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (settings: ClaraHubSnoozeSettings) => client!.snooze.updateSettings(settings),
    onSuccess: (settings) => {
      queryClient.setQueryData(queryKeys.snoozeSettings, settings)
      // A shorter time can return threads at once.
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
    },
  })
}
