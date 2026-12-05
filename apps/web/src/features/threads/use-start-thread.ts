import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import type {
  ClaraProjectLocation,
  ClaraSpace,
  ClaraThread,
  ClaraThreadActiveOutput,
} from '@clara/api-contract'
import {
  readDefaultAgent,
  readLastAgent,
  resolveDefaultAgent,
} from '@/features/agents/default-agent'
import { useAgents } from '@/features/catalog/use-catalog'
import type { PromptFile } from '@/features/chat/use-chat'
import {
  hiddenModelsFor,
  readHiddenModels,
  resolveInheritedModel,
} from '@/features/models/visibility'
import { isLocationStartable } from '@/features/projects/project-locations'
import {
  inspectEmptyDraft,
  selectDraftScopeThreads,
  selectEmptyDraftCandidates,
} from '@/features/threads/empty-draft'
import { latestThreadForHarness } from '@/features/projects/project-locations'
import { useCreateThread, useThreads, type CreateThreadInput } from '@/features/threads/use-threads'
import type { ClaraClient } from '@clara/sdk'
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
  /** The agent resolved for the target harness. */
  agent?: string
  /** Unsent composer text carried into the new thread. */
  draftText?: string
  /** Unsent attachments carried into the new thread. */
  draftFiles?: PromptFile[]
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
    if (options?.agent) {
      await client.thread
        .switchAgent({ threadID: thread.id, agent: options.agent })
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

export function useStartThread({
  spaceID,
  space,
  location,
  agent,
}: {
  spaceID: string | undefined
  space?: ClaraSpace
  location: ClaraProjectLocation | null | undefined
  /** Latest thread's agent, used when no default has been chosen yet. */
  agent?: CreateThreadInput['agent']
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { client } = useClaraConnection()
  const createThread = useCreateThread()
  const agentsQuery = useAgents(location?.harnessID)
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

      const targetAgent =
        options?.agent ??
        resolveDefaultAgent({
          settings: readDefaultAgent(target.harnessID),
          lastAgent: readLastAgent(target.harnessID),
          fallbackAgent: target.harnessID === location?.harnessID ? agent : undefined,
          agents: target.harnessID === location?.harnessID ? agentsQuery.data : undefined,
        })

      startingSpaces.add(targetSpaceID)
      setStarting(true)

      try {
        // A composer handoff asks for a specific harness and carries its text,
        // so it keeps the create path instead of reusing a draft elsewhere.
        const reuseAllowed =
          client != null && options?.draftText === undefined && options?.draftFiles === undefined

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
            selectDraftScopeThreads(spaceThreads ?? [], target)
          )
          if (reused) {
            saveLastProject(targetSpaceID, target.projectID)
            saveLastLocation(target.projectID, target.id)
            await prepareReusedDraft(
              client,
              reused.thread,
              target,
              options,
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
          agent: targetAgent,
          model: options?.model ?? modelForHarness(target.harnessID),
        })
        saveLastProject(targetSpaceID, target.projectID)
        saveLastLocation(target.projectID, target.id)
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
      agent,
      agentsQuery.data,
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
