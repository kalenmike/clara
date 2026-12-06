import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { toast } from 'sonner'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { resolveInheritedModel } from '@/features/models/visibility'
import {
  forwardFiles,
  forwardText,
  forwardTitle,
  forwardTitleFromText,
} from '@/features/threads/forward'
import type { ChatComposeState } from '@/features/threads/use-start-thread'
import { queryKeys } from '@clara/sdk'
import { saveDraft } from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'

type ThreadTarget = {
  thread: ClaraThread | undefined
  spaceID: string | undefined
}

type ForwardInput = {
  message: ClaraThreadMessage
  /** A selected slice of the reply. When present it replaces the whole message. */
  text?: string
}

/**
 * Create an empty draft and hand the forwarded message to the reply window as
 * editable text. Nothing reaches the server until the person sends it.
 */
export function useForwardMessage({ thread, spaceID }: ThreadTarget) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { visibility } = useModelVisibility(thread?.harnessID)

  return useMutation({
    mutationFn: async ({ message, text: selected }: ForwardInput) => {
      if (!thread || !client) throw new Error('No thread to forward from')

      const selection = selected?.trim() ?? ''
      const text = selection || forwardText(message)
      const files = selection ? [] : forwardFiles(message)
      if (text.trim().length === 0 && files.length === 0) {
        throw new Error('This message has nothing to forward')
      }

      const targetSpaceID = spaceID ?? thread.spaceID
      const created = await client.thread.create({
        title: selection ? forwardTitleFromText(selection) : forwardTitle(message),
        agent: thread.agent,
        model: resolveInheritedModel(thread.model, visibility),
        ...(thread.harnessID ? { harnessID: thread.harnessID } : {}),
        ...(targetSpaceID ? { spaceID: targetSpaceID } : {}),
        location: { directory: thread.location.directory },
      })
      saveDraft(created.id, text)

      return { created, text, files }
    },
    onSuccess: ({ created, text, files }) => {
      queryClient.setQueryData(queryKeys.thread(created.id), created)
      void queryClient.invalidateQueries({ queryKey: ['threads'] })

      const targetSpace = spaceID ?? thread?.spaceID
      if (!targetSpace) return

      const state: ChatComposeState = {
        compose: true,
        draftText: text,
        draftFiles: files,
      }
      navigate(`/s/${targetSpace}/t/${created.id}`, { state })
    },
    onError: () => {
      toast.error(`Could not forward the message to a new thread`)
    },
  })
}
