import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import type { ClaraModelRef, ClaraProjectLocation, ClaraSpace } from '@clara/api-contract'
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
import { isLocationStartable, latestThreadForHarness } from '@/features/projects/project-locations'
import {
  createLocalDraft,
  localDraftModeFromRequest,
  readLocalDrafts,
  removeLocalDraft,
  selectReusableLocalDraft,
  updateLocalDraft,
  type LocalDraft,
} from '@/features/threads/local-drafts'
import { useThreads } from '@/features/threads/use-threads'
import { saveDraft, saveLastLocation, saveLastProject } from '@/lib/storage'
import { spaceHomePath } from '@/lib/routes'

export type ChatComposeState = {
  compose?: boolean
  /** Drop staged model, mode, and agent choices left on a reused draft. */
  resetStaged?: boolean
  draftText?: string
  draftFiles?: PromptFile[]
}

type StartThreadOptions = {
  /** A harness and model chosen in the New thread picker. */
  model?: ClaraModelRef
  /** A mode chosen while creating the thread. Defaults to the saved preference. */
  mode?: 'plan' | 'act'
  modeID?: string
  /** Unsent composer text carried into the new thread. */
  draftText?: string
  /** Unsent attachments carried into the new thread. */
  draftFiles?: PromptFile[]
  /**
   * Set when this is not where the person expected to start. The composer points
   * it out, and the last-used project stays until they accept this one.
   */
  fallback?: StartFallback
}

/** Guard creation across New buttons on different screens for the same space. */
const startingSpaces = new Set<string>()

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
  location,
}: {
  spaceID: string | undefined
  space?: ClaraSpace
  location: ClaraProjectLocation | null | undefined
}) {
  const navigate = useNavigate()
  const threadsQuery = useThreads(spaceID ?? null, '', Boolean(spaceID && location))
  const [starting, setStarting] = useState(false)

  /**
   * A model belongs to a harness, not a directory. The newest thread on the
   * chosen harness supplies the default model so it survives a change of
   * directory on the same machine; hidden models still fall back to the
   * harness default.
   */
  const modelForHarness = useCallback(
    (harnessID: string, emptyDrafts: readonly { id: string }[] = []) => {
      // An empty draft's own model is what New resets, so it is not a source.
      const ignored = new Set(emptyDrafts.map((draft) => draft.id))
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
        const reuseAllowed = options?.draftText === undefined && options?.draftFiles === undefined
        const emptyDrafts = reuseAllowed
          ? readLocalDrafts().filter((draft) => !hasUnsentInput(draft.id))
          : []
        const model = options?.model ?? modelForHarness(target.harnessID, emptyDrafts)
        const mode = localDraftModeFromRequest(modeRequest)
        const harnessProjectID = target.harnessProjectIDs[0] ?? target.projectID

        /** Keep one empty draft: drop the others once the view has moved on. */
        const removeOtherDrafts = (keptID: string) => {
          for (const draft of emptyDrafts) {
            if (draft.id !== keptID) removeLocalDraft(draft.id)
          }
        }

        // A local draft can be reopened only in the same Project, folder, and
        // harness; any other empty draft is replaced by the new one.
        const reusable = selectReusableLocalDraft(emptyDrafts, {
          projectID: target.projectID,
          harnessID: target.harnessID,
          directory,
        })
        if (reusable) {
          updateLocalDraft(reusable.id, {
            spaceID: targetSpaceID,
            projectID: target.projectID,
            locationID: target.id,
            harnessID: target.harnessID,
            directory,
            harnessProjectID,
            model,
            mode,
          })
          rememberStart(reusable.id, targetSpaceID, target, options?.fallback)
          navigate(`${spaceHomePath(targetSpaceID)}/t/${reusable.id}`, {
            state: { compose: true, resetStaged: true } satisfies ChatComposeState,
          })
          removeOtherDrafts(reusable.id)
          return { ...reusable, model, mode } satisfies LocalDraft
        }

        const draft = createLocalDraft({
          spaceID: targetSpaceID,
          projectID: target.projectID,
          locationID: target.id,
          harnessID: target.harnessID,
          directory,
          harnessProjectID,
          ...(model ? { model } : {}),
          ...(mode ? { mode } : {}),
        })
        if (options?.draftText !== undefined) saveDraft(draft.id, options.draftText)
        rememberStart(draft.id, targetSpaceID, target, options?.fallback)
        const state: ChatComposeState = {
          compose: true,
          ...(options?.draftText !== undefined ? { draftText: options.draftText } : {}),
          ...(options?.draftFiles !== undefined ? { draftFiles: options.draftFiles } : {}),
        }
        navigate(`${spaceHomePath(targetSpaceID)}/t/${draft.id}`, { state })
        removeOtherDrafts(draft.id)
        return draft
      } catch {
        return undefined
      } finally {
        startingSpaces.delete(targetSpaceID)
        setStarting(false)
      }
    },
    [location, modelForHarness, navigate, spaceID]
  )

  return { startThread, pending: starting }
}
