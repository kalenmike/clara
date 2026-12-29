import { useCallback, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import type {
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpace,
  ClaraThread,
  ClaraThreadMessage,
} from '@clara/api-contract'
import { toast } from '@clara/ui/components/sonner'
import { useModelVisibility } from '@/features/models/use-model-visibility'
import { resolveInheritedModel } from '@/features/models/visibility'
import {
  defaultForwardProject,
  forwardInheritsSourceSettings,
  forwardPayload,
  forwardProjectCandidates,
  resolveForwardLocation,
  resolveSourceForwardTarget,
  type ForwardPayload,
} from '@/features/threads/forward'
import type { ChatComposeState } from '@/features/threads/use-start-thread'
import { queryKeys } from '@clara/sdk'
import { errorMessage } from '@/lib/errors'
import {
  readLastLocation,
  readLastProject,
  readProjectFilter,
  saveDraft,
  saveLastLocation,
  saveLastProject,
} from '@/lib/storage'
import { useClaraConnection } from '@clara/sdk-react'

type ThreadTarget = {
  thread: ClaraThread | undefined
  spaceID: string | undefined
  space: ClaraSpace | null | undefined
}

type ForwardInput = {
  message: ClaraThreadMessage
  /** A selected slice of the reply. When present it replaces the whole message. */
  text?: string
}

export type PendingForwardChoice = {
  payload: ForwardPayload
  projects: readonly ClaraProject[]
  initialProjectID: string
}

type ForwardRun = {
  payload: ForwardPayload
  project: ClaraProject
  location: ClaraProjectLocation
}

/**
 * Create an empty draft and hand the forwarded message to the reply window as
 * editable text. Nothing reaches the server until the person sends it.
 *
 * With more than one active Project, the request waits for a Project choice in
 * the selector; with one it forwards straight away.
 */
export function useForwardMessage({ thread, spaceID, space }: ThreadTarget) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { visibility } = useModelVisibility(thread?.harnessID)
  const [pendingChoice, setPendingChoice] = useState<PendingForwardChoice | null>(null)
  const submitting = useRef(false)

  const { mutate: runForward, isPending } = useMutation({
    mutationFn: async ({ payload, project, location }: ForwardRun) => {
      if (!thread || !client) throw new Error('No thread to forward from')

      const targetSpaceID = spaceID ?? thread.spaceID
      const sameHarness = forwardInheritsSourceSettings(thread.harnessID, location.harnessID)
      const created = await client.thread.create({
        title: payload.title,
        ...(sameHarness
          ? {
              agent: thread.agent,
              model: resolveInheritedModel(thread.model, visibility),
            }
          : {}),
        harnessID: location.harnessID,
        ...(targetSpaceID ? { spaceID: targetSpaceID } : {}),
        projectID: project.id,
        locationID: location.id,
        location: { directory: location.canonical ?? location.directory },
      })
      saveDraft(created.id, payload.text)
      if (targetSpaceID) {
        saveLastProject(targetSpaceID, project.id)
        saveLastLocation(project.id, location.id)
      }

      return { created, payload, targetSpaceID }
    },
    onSuccess: ({ created, payload, targetSpaceID }) => {
      setPendingChoice(null)
      queryClient.setQueryData(queryKeys.thread(created.id), created)
      void queryClient.invalidateQueries({ queryKey: ['threads'] })

      if (!targetSpaceID) return
      const state: ChatComposeState = {
        compose: true,
        draftText: payload.text,
        draftFiles: payload.files,
      }
      navigate(`/s/${targetSpaceID}/t/${created.id}`, { state })
    },
    onError: (cause) => {
      toast.error('Could not forward the message to a new thread', {
        description: errorMessage(cause),
      })
    },
    onSettled: () => {
      submitting.current = false
    },
  })

  const requestForward = useCallback(
    (input: ForwardInput) => {
      if (!thread || !client) {
        toast.error('Could not forward the message to a new thread', {
          description: 'No thread to forward from',
        })
        return
      }
      if (submitting.current || isPending) return

      let payload: ForwardPayload
      try {
        payload = forwardPayload(input.message, input.text)
      } catch (cause) {
        toast.error('Could not forward the message to a new thread', {
          description: errorMessage(cause),
        })
        return
      }

      const targetSpaceID = spaceID ?? thread.spaceID
      const filter = targetSpaceID ? readProjectFilter(targetSpaceID) : null
      const candidates = forwardProjectCandidates(space, filter)

      if (candidates.length > 1) {
        const initial = defaultForwardProject(space, candidates, {
          sourceProjectID: thread.projectID,
          lastProjectID: targetSpaceID ? readLastProject(targetSpaceID) : null,
        })
        if (!initial) return
        setPendingChoice({
          payload,
          projects: candidates,
          initialProjectID: initial.id,
        })
        return
      }

      let project: ClaraProject | undefined
      let location: ClaraProjectLocation | undefined
      if (candidates.length === 1) {
        project = candidates[0]
        location = project
          ? resolveForwardLocation(project, thread, {
              lastLocationID: readLastLocation(project.id),
            })
          : undefined
      } else {
        const fallback = resolveSourceForwardTarget(space, thread, readLastLocation)
        project = fallback?.project
        location = fallback?.location
      }

      if (!project || !location) {
        toast.error('Could not forward the message to a new thread', {
          description:
            'No active Project can start a thread here. Add or reconnect a Project, or adjust the Project filter.',
        })
        return
      }

      submitting.current = true
      runForward({ payload, project, location })
    },
    [client, isPending, runForward, space, spaceID, thread]
  )

  const confirmForward = useCallback(
    (projectID: string) => {
      if (!pendingChoice || !thread || !client) return
      if (submitting.current || isPending) return
      const project = pendingChoice.projects.find((item) => item.id === projectID)
      if (!project) return
      const location = resolveForwardLocation(project, thread, {
        lastLocationID: readLastLocation(project.id),
      })
      if (!location) {
        toast.error('Could not forward the message to a new thread', {
          description: 'The chosen Project has no active location that can start a thread.',
        })
        return
      }
      submitting.current = true
      runForward({ payload: pendingChoice.payload, project, location })
    },
    [client, isPending, pendingChoice, runForward, thread]
  )

  const cancelForward = useCallback(() => {
    if (submitting.current || isPending) return
    setPendingChoice(null)
  }, [isPending])

  return {
    requestForward,
    confirmForward,
    cancelForward,
    pendingChoice,
    isPending,
  }
}
