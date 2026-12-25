import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import type { ClaraProjectLocation, ClaraSpace, ClaraThread } from '@clara/api-contract'
import { resolveDefaultModeRequest } from '@/features/agents/default-mode'
import { hasUnsentInput } from '@/features/chat/unsent-input'
import type { PromptFile } from '@/features/chat/use-chat'
import {
  hiddenModelsFor,
  readHiddenModels,
  resolveInheritedModel,
} from '@/features/models/visibility'
import type { StartFallback } from '@/features/projects/new-thread-target'
import { setStartFallback } from '@/features/projects/start-fallback-store'
import { isLocationStartable } from '@/features/projects/project-locations'
import {
  canResetDraft,
  discardEmptyDraft,
  findOwnEmptyDrafts,
  selectDraftScopeThreads,
} from '@/features/threads/empty-draft'
import { latestThreadForHarness } from '@/features/projects/project-locations'
import { useCreateThread, useThreads, type CreateThreadInput } from '@/features/threads/use-threads'
import { queryKeys, type ClaraClient } from '@clara/sdk'
import { rememberOwnDraft, saveLastLocation, saveLastProject } from '@/lib/storage'
import { spaceHomePath } from '@/lib/routes'
import { useClaraConnection } from '@clara/sdk-react'

export type ChatComposeState = {
  compose?: boolean
  /** Drop staged model, mode, and agent choices left on a reused draft. */
  resetStaged?: boolean
  draftText?: string
  draftFiles?: PromptFile[]
}

type StartThreadOptions = {
  /** A harness and model chosen in the New thread picker. */
  model?: CreateThreadInput['model']
  /** A mode chosen while creating the thread. Defaults to the saved preference. */
  mode?: 'plan' | 'act'
  modeID?: string
  /** Unsent composer text carried into the new thread. */
  draftText?: string
  /** Unsent attachments carried into the new thread. */
  draftFiles?: PromptFile[]
  /** Links the new thread to a draft Case. Always creates a fresh thread. */
  caseID?: string
  /**
   * Set when this is not where the person expected to start. The composer points
   * it out, and the last-used project stays until they accept this one.
   */
  fallback?: StartFallback
}

/** Guard creation across New buttons on different screens for the same space. */
const startingSpaces = new Set<string>()

type DraftSettings = Pick<CreateThreadInput, 'model' | 'mode' | 'modeID'>

/** Put a reused draft back to the settings a new thread would start with. */
async function resetDraft(
  client: ClaraClient,
  thread: ClaraThread,
  { model, mode, modeID }: DraftSettings
): Promise<boolean> {
  if (!canResetDraft(thread, { model, mode, modeID })) return false
  try {
    if (model) await client.thread.switchModel({ threadID: thread.id, model })
    if (mode || modeID) {
      await client.thread.switchMode({
        threadID: thread.id,
        ...(mode ? { mode } : {}),
        ...(modeID ? { optionID: modeID } : {}),
      })
    }
    return true
  } catch {
    return false
  }
}

function rememberStart(
  threadID: string,
  spaceID: string,
  target: ClaraProjectLocation,
  fallback: StartFallback | undefined
) {
  setStartFallback(threadID, fallback ?? null)
  if (fallback) return
  saveLastProject(spaceID, target.projectID)
  saveLastLocation(target.projectID, target.id)
}

export function useStartThread({
  spaceID,
  space,
  location,
}: {
  spaceID: string | undefined
  space?: ClaraSpace
  location: ClaraProjectLocation | null | undefined
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { client } = useClaraConnection()
  const createThread = useCreateThread()
  const threadsQuery = useThreads(spaceID ?? null, '', Boolean(spaceID && location))
  const [starting, setStarting] = useState(false)

  /**
   * A model belongs to a harness, not a directory. The newest thread on the
   * chosen harness supplies the default model so it survives a change of
   * directory on the same machine; hidden models still fall back to the
   * harness default.
   */
  const modelForHarness = useCallback(
    (harnessID: string, emptyDrafts: readonly ClaraThread[] = []) => {
      // An empty draft's own model is what New resets, so it is not a source.
      const ignored = new Set(emptyDrafts.map((thread) => thread.id))
      const threads = (threadsQuery.data?.data ?? []).filter((thread) => !ignored.has(thread.id))
      const latest = latestThreadForHarness(threads, harnessID)
      return resolveInheritedModel(latest?.model, hiddenModelsFor(readHiddenModels(), harnessID))
    },
    [threadsQuery.data?.data]
  )

  const startThread = useCallback(
    async (nextLocation?: ClaraProjectLocation, options?: StartThreadOptions) => {
      const target = nextLocation ?? location
      const directory = target?.canonical ?? target?.directory
      const targetSpaceID = spaceID
      if (!targetSpaceID || !target || !directory) return undefined
      if (!isLocationStartable(target)) return undefined
      if (startingSpaces.has(targetSpaceID)) return undefined

      const modeRequest =
        options?.mode || options?.modeID
          ? {
              ...(options.mode ? { mode: options.mode } : {}),
              ...(options.modeID ? { modeID: options.modeID } : {}),
            }
          : resolveDefaultModeRequest(target.harnessID)

      startingSpaces.add(targetSpaceID)
      setStarting(true)

      try {
        // A composer handoff asks for a specific harness and carries its text,
        // so it keeps the create path instead of reusing a draft elsewhere.
        const reuseAllowed =
          client != null &&
          options?.caseID === undefined &&
          options?.draftText === undefined &&
          options?.draftFiles === undefined

        const emptyDrafts = reuseAllowed ? await findOwnEmptyDrafts(client) : []
        const model = options?.model ?? modelForHarness(target.harnessID, emptyDrafts)

        /** Keep one empty draft: drop the others once the view has moved on. */
        const removeOtherDrafts = (keptID: string) => {
          const others = emptyDrafts.filter((draft) => draft.id !== keptID)
          if (!client || others.length === 0) return
          void Promise.all(
            others.map((draft) =>
              discardEmptyDraft(client, draft.id, () => !hasUnsentInput(draft.id))
            )
          ).then((results) => {
            if (!results.includes('deleted')) return
            void queryClient.invalidateQueries({ queryKey: ['threads'] })
          })
        }

        // A thread cannot change project or harness, so only a draft already in
        // the target can be reopened. Any other is replaced by the new thread.
        const reusable = selectDraftScopeThreads(
          emptyDrafts,
          target,
          space?.projects.find((project) => project.id === target.projectID)?.locations
        )[0]
        if (
          client &&
          reusable &&
          (await resetDraft(client, reusable, { model, ...modeRequest })) &&
          !hasUnsentInput(reusable.id)
        ) {
          rememberStart(reusable.id, targetSpaceID, target, options?.fallback)
          void queryClient.invalidateQueries({ queryKey: queryKeys.thread(reusable.id) })
          void queryClient.invalidateQueries({ queryKey: ['threads'] })
          navigate(`${spaceHomePath(targetSpaceID)}/t/${reusable.id}`, {
            state: { compose: true, resetStaged: true } satisfies ChatComposeState,
          })
          removeOtherDrafts(reusable.id)
          return reusable
        }

        const thread = await createThread.mutateAsync({
          directory,
          harnessID: target.harnessID,
          spaceID: targetSpaceID,
          projectID: target.projectID,
          locationID: target.id,
          ...(options?.caseID ? { caseID: options.caseID } : {}),
          ...modeRequest,
          model,
        })
        if (!options?.caseID) rememberOwnDraft(thread.id)
        rememberStart(thread.id, targetSpaceID, target, options?.fallback)
        if (options?.caseID) {
          void queryClient.invalidateQueries({ queryKey: queryKeys.case(options.caseID) })
          void queryClient.invalidateQueries({ queryKey: queryKeys.casesRoot })
        }
        const state: ChatComposeState = {
          compose: true,
          ...(options?.draftText !== undefined ? { draftText: options.draftText } : {}),
          ...(options?.draftFiles !== undefined ? { draftFiles: options.draftFiles } : {}),
        }
        navigate(`${spaceHomePath(targetSpaceID)}/t/${thread.id}`, { state })
        removeOtherDrafts(thread.id)
        return thread
      } catch {
        return undefined
      } finally {
        startingSpaces.delete(targetSpaceID)
        setStarting(false)
      }
    },
    [
      client,
      createThread,
      location,
      modelForHarness,
      navigate,
      queryClient,
      threadsQuery.data,
      space,
      spaceID,
    ]
  )

  return { startThread, pending: createThread.isPending || starting }
}
