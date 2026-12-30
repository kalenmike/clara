import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ClaraClient } from '@clara/sdk'
import { describeConnectionError } from '@clara/sdk'
import type { ClaraPlanUsage, ClaraThread, ClaraUsageReminder } from '@clara/api-contract'
import { toast } from '@clara/ui/components/sonner'
import { useClaraConnection } from '@clara/sdk-react'
import {
  removeUsageReminder,
  upsertUsageReminder,
  usageRemindersKey,
} from '@/features/usage/usage-reminders'

export type CreateUsageReminderInput = {
  providerID: string
  plan: string
  windowID: string
}

export async function loadUsageReminders(
  client: { usage: Pick<ClaraClient['usage'], 'listReminders'> },
  harnessID: string,
  signal?: AbortSignal
): Promise<ClaraUsageReminder[]> {
  const result = await client.usage.listReminders({ harnessID }, signal ? { signal } : undefined)
  return result.reminders
}

/** Open limit-reset reminders for one harness, owned by the hub. */
export function useUsageReminders(
  thread: ClaraThread | undefined,
  usage: ClaraPlanUsage | undefined
) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const harnessID = thread?.harnessID
  const directory = thread?.location.directory
  const queryKey = usageRemindersKey(harnessID)

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => loadUsageReminders(client!, harnessID!, signal),
    enabled: Boolean(client && harnessID && usage),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    // Another open tab can set the same hub reminder without producing a
    // thread event, so keep the shared control current while it is visible.
    refetchInterval: 30_000,
    retry: false,
  })

  const create = useMutation({
    mutationFn: (input: CreateUsageReminderInput) => {
      if (!client || !harnessID) throw new Error('The harness is not connected')
      return client.usage.createReminder({
        harnessID,
        ...(directory === undefined ? {} : { directory }),
        providerID: input.providerID,
        plan: input.plan,
        windowID: input.windowID,
      })
    },
    onSuccess: ({ reminder }) => {
      queryClient.setQueryData<ClaraUsageReminder[]>(queryKey, (current) =>
        upsertUsageReminder(current, reminder)
      )
    },
    onError: (cause) => {
      toast.error('Could not set the usage reminder', {
        description: describeConnectionError(cause),
      })
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey })
    },
  })

  const cancel = useMutation({
    mutationFn: (reminderID: string) => {
      if (!client) throw new Error('Not connected')
      return client.usage.cancelReminder(reminderID)
    },
    onSuccess: (_result, reminderID) => {
      queryClient.setQueryData<ClaraUsageReminder[]>(queryKey, (current) =>
        removeUsageReminder(current, reminderID)
      )
    },
    onError: (cause) => {
      toast.error('Could not cancel the usage reminder', {
        description: describeConnectionError(cause),
      })
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey })
    },
  })

  return {
    reminders: query.data ?? [],
    loading: query.isPending,
    create: create.mutate,
    creating: create.isPending,
    cancel: cancel.mutate,
    cancelling: cancel.isPending,
  }
}
