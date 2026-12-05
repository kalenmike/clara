import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { clearThreadMailboxOnEngage } from '@/features/threads/engage'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

export type FormAnswerValue = string | number | boolean | string[]

export function useThreadForms(threadID: string) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.forms(threadID),
    queryFn: () => client!.thread.form.list({ threadID }),
    enabled: Boolean(client && threadID),
    refetchInterval: 15_000,
  })
}

export function useReplyForm(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { formID: string; answer: Record<string, FormAnswerValue> }) => {
      await clearThreadMailboxOnEngage(client!, queryClient, threadID)
      return client!.thread.form.reply({
        threadID,
        formID: input.formID,
        answer: input.answer,
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.forms(threadID) })
    },
  })
}

export function useRejectForm(threadID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { formID: string; message?: string }) => {
      await clearThreadMailboxOnEngage(client!, queryClient, threadID)
      return client!.thread.form.cancel({
        threadID,
        formID: input.formID,
        message: input.message,
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.forms(threadID) })
    },
  })
}
