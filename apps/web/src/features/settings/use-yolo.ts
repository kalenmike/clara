import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ClaraHubYoloSettings } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/**
 * The hub-wide YOLO switch. Another device or the CLI can change it and no
 * event reports that, so it is read on the same cadence as permissions. An
 * older hub has no route, so the query fails.
 */
export function useYoloSettings() {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.yoloSettings,
    queryFn: ({ signal }) => client!.yolo.settings({ signal }),
    enabled: Boolean(client),
    refetchInterval: 15_000,
  })
}

export function useUpdateYoloSettings() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (settings: ClaraHubYoloSettings) => client!.yolo.updateSettings(settings),
    onSuccess: (settings) => {
      queryClient.setQueryData(queryKeys.yoloSettings, settings)
      void queryClient.invalidateQueries({ queryKey: queryKeys.permissions })
    },
  })
}
