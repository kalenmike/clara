import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import type {
  ClaraProjectLocation,
  ClaraSpace,
  ClaraThread,
  ClaraThreadActiveOutput,
} from '@clara/api-contract'
import { resolveDefaultModeRequest } from '@/features/agents/default-mode'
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
  inspectEmptyDraft,
  selectDraftScopeThreads,
  selectEmptyDraftCandidates,
} from '@/features/threads/empty-draft'
import { latestThreadForHarness } from '@/features/projects/project-locations'
import { useCreateThread, useThreads, type CreateThreadInput } from '@/features/threads/use-threads'
import { queryKeys, type ClaraClient } from '@clara/sdk'
import { readDraft, saveLastLocation, saveLastProject } from '@/lib/storage'
import { spaceHomePath } from '@/lib/routes'
import { useClaraConnection } from '@clara/sdk-react'

export type ChatComposeState = {
  compose?: boolean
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

type ReusedDraft = {
  thread: ClaraThread
  duplicates: ClaraThread[]
}

/** Guard creation across New buttons on different screens for the same space. */
const startingSpaces = new Set<string>()

/**
 * Find an existing empty draft in the space and confirm it with the harness.
 * The newest confirmed empty thread wins; the rest are duplicates to remove.
 */
async function findReusableDraft(
  client: ClaraClient,
  threads: readonly ClaraThread[]
): Promise<ReusedDraft | undefined> {
  const candidates = selectEmptyDraftCandidates(
    threads,
    (threadID) => readDraft(threadID).trim().length > 0
  )
  if (candidates.length === 0) return undefined

  let running: ClaraThreadActiveOutput
  try {
    running = await client.thread.active()
  } catch {
    // Without the active map an empty-looking thread may be a live run.
    return undefined
  }

  const empty: ClaraThread[] = []
  for (const candidate of candidates) {
    if ((await inspectEmptyDraft(client, candidate.id, { running })) === 'empty') {
      empty.push(candidate)
    }
  }
  if (empty.length === 0) return undefined
  return { thread: empty[0], duplicates: empty.slice(1) }
}

/**
 * A reused draft keeps its own harness. Apply the picker's model and agent when
 * they belong to that same harness, then clean up the extra empty rows without
 * blocking navigation.
 */
async function prepareReusedDraft(
  client: ClaraClient,
  thread: ClaraThread,
  target: ClaraProjectLocation,
  options: StartThreadOptions | undefined,
  duplicates: ClaraThread[],
  onCleanup: () => void
) {
  if (!thread.harnessID || thread.harnessID === target.harnessID) {
    if (options?.model) {
      await client.thread
        .switchModel({ threadID: thread.id, model: options.model })
        .catch(() => undefined)
    }
    if (options?.mode || options?.modeID) {
      await client.thread
        .switchMode({
          threadID: thread.id,
          ...(options.mode ? { mode: options.mode } : {}),
          ...(options.modeID ? { optionID: options.modeID } : {}),
        })
        .catch(() => undefined)
    }
  }

  if (duplicates.length === 0) return
  void Promise.allSettled(
    duplicates.map((duplicate) => client.thread.remove({ threadID: duplicate.id }))
  ).then((results) => {
    if (results.some((result) => result.status === 'fulfilled')) onCleanup()
  })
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
    (harnessID: string) => {
      const latest = latestThreadForHarness(threadsQuery.data?.data ?? [], harnessID)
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

        if (reuseAllowed) {
          // A cold start has not loaded the list yet. Read it before creating so
          // an old empty draft is still found instead of adding another one.
          let spaceThreads = threadsQuery.data?.data
          if (!spaceThreads) {
            spaceThreads = await client.thread
              .list({ space: targetSpaceID, archived: false, limit: 50 })
              .then((response) => response.data)
              .catch(() => undefined)
          }

          // Only drafts in the target project may be reused. The list still
          // covers the whole space, so scope it before the empty check.
          const reused = await findReusableDraft(
            client,
            selectDraftScopeThreads(
              spaceThreads ?? [],
              target,
              space?.projects.find((project) => project.id === target.projectID)?.locations
            )
          )
          if (reused) {
            rememberStart(reused.thread.id, targetSpaceID, target, options?.fallback)
            await prepareReusedDraft(
              client,
              reused.thread,
              target,
              { ...options, ...modeRequest },
              reused.duplicates,
              () => {
                void queryClient.invalidateQueries({ queryKey: ['threads'] })
              }
            )
            navigate(`${spaceHomePath(targetSpaceID)}/t/${reused.thread.id}`, {
              state: { compose: true } satisfies ChatComposeState,
            })
            return reused.thread
          }
        }

        const thread = await createThread.mutateAsync({
          directory,
          harnessID: target.harnessID,
          spaceID: targetSpaceID,
          projectID: target.projectID,
          locationID: target.id,
          ...(options?.caseID ? { caseID: options.caseID } : {}),
          ...modeRequest,
          model: options?.model ?? modelForHarness(target.harnessID),
        })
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
