import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { clearSessionMailboxOnEngage } from '@/features/sessions/engage'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

export type FormAnswerValue = string | number | boolean | string[]

export function useSessionForms(sessionID: string) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.forms(sessionID),
    queryFn: () => client!.session.form.list({ sessionID }),
    enabled: Boolean(client && sessionID),
    refetchInterval: 15_000,
  })
}

export function useReplyForm(sessionID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { formID: string; answer: Record<string, FormAnswerValue> }) => {
      await clearSessionMailboxOnEngage(client!, queryClient, sessionID)
      return client!.session.form.reply({
        sessionID,
        formID: input.formID,
        answer: input.answer,
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.forms(sessionID) })
    },
  })
}

export function useRejectForm(sessionID: string) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { formID: string; message?: string }) => {
      await clearSessionMailboxOnEngage(client!, queryClient, sessionID)
      return client!.session.form.cancel({
        sessionID,
        formID: input.formID,
        message: input.message,
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.forms(sessionID) })
    },
  })
}
