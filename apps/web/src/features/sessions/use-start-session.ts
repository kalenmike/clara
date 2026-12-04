import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import type {
  ClaraProjectLocation,
  ClaraSpace,
  ClaraSession,
  ClaraSessionActiveOutput,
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
  selectDraftScopeSessions,
  selectEmptyDraftCandidates,
} from '@/features/sessions/empty-draft'
import { latestSessionForHarness } from '@/features/projects/project-locations'
import {
  useCreateSession,
  useSessions,
  type CreateSessionInput,
} from '@/features/sessions/use-sessions'
import type { ClaraClient } from '@clara/sdk'
import { readDraft, saveLastLocation, saveLastProject } from '@/lib/storage'
import { spaceHomePath } from '@/lib/routes'
import { useClaraConnection } from '@clara/sdk-react'

export type ChatComposeState = {
  compose?: boolean
  draftText?: string
  draftFiles?: PromptFile[]
}

type StartSessionOptions = {
  /** A harness and model chosen in the New thread picker. */
  model?: CreateSessionInput['model']
  /** The agent resolved for the target harness. */
  agent?: string
  /** Unsent composer text carried into the new session. */
  draftText?: string
  /** Unsent attachments carried into the new session. */
  draftFiles?: PromptFile[]
}

type ReusedDraft = {
  session: ClaraSession
  duplicates: ClaraSession[]
}

/** Guard creation across New buttons on different screens for the same space. */
const startingSpaces = new Set<string>()

/**
 * Find an existing empty draft in the space and confirm it with the harness.
 * The newest confirmed empty thread wins; the rest are duplicates to remove.
 */
async function findReusableDraft(
  client: ClaraClient,
  sessions: readonly ClaraSession[]
): Promise<ReusedDraft | undefined> {
  const candidates = selectEmptyDraftCandidates(
    sessions,
    (sessionID) => readDraft(sessionID).trim().length > 0
  )
  if (candidates.length === 0) return undefined

  let running: ClaraSessionActiveOutput
  try {
    running = await client.session.active()
  } catch {
    // Without the active map an empty-looking thread may be a live run.
    return undefined
  }

  const empty: ClaraSession[] = []
  for (const candidate of candidates) {
    if ((await inspectEmptyDraft(client, candidate.id, { running })) === 'empty') {
      empty.push(candidate)
    }
  }
  if (empty.length === 0) return undefined
  return { session: empty[0], duplicates: empty.slice(1) }
}

/**
 * A reused draft keeps its own harness. Apply the picker's model and agent when
 * they belong to that same harness, then clean up the extra empty rows without
 * blocking navigation.
 */
async function prepareReusedDraft(
  client: ClaraClient,
  session: ClaraSession,
  target: ClaraProjectLocation,
  options: StartSessionOptions | undefined,
  duplicates: ClaraSession[],
  onCleanup: () => void
) {
  if (!session.harnessID || session.harnessID === target.harnessID) {
    if (options?.model) {
      await client.session
        .switchModel({ sessionID: session.id, model: options.model })
        .catch(() => undefined)
    }
    if (options?.agent) {
      await client.session
        .switchAgent({ sessionID: session.id, agent: options.agent })
        .catch(() => undefined)
    }
  }

  if (duplicates.length === 0) return
  void Promise.allSettled(
    duplicates.map((duplicate) => client.session.remove({ sessionID: duplicate.id }))
  ).then((results) => {
    if (results.some((result) => result.status === 'fulfilled')) onCleanup()
  })
}

export function useStartSession({
  spaceID,
  space,
  location,
  agent,
}: {
  spaceID: string | undefined
  space?: ClaraSpace
  location: ClaraProjectLocation | null | undefined
  /** Latest session's agent, used when no default has been chosen yet. */
  agent?: CreateSessionInput['agent']
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { client } = useClaraConnection()
  const createSession = useCreateSession()
  const agentsQuery = useAgents(location?.harnessID)
  const sessionsQuery = useSessions(spaceID ?? null, '', Boolean(spaceID && location))
  const [starting, setStarting] = useState(false)

  /**
   * A model belongs to a harness, not a directory. The newest session on the
   * chosen harness supplies the default model so it survives a change of
   * directory on the same machine; hidden models still fall back to the
   * harness default.
   */
  const modelForHarness = useCallback(
    (harnessID: string) => {
      const latest = latestSessionForHarness(sessionsQuery.data?.data ?? [], harnessID)
      return resolveInheritedModel(latest?.model, hiddenModelsFor(readHiddenModels(), harnessID))
    },
    [sessionsQuery.data?.data]
  )

  const startSession = useCallback(
    async (nextLocation?: ClaraProjectLocation, options?: StartSessionOptions) => {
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
          let spaceSessions = sessionsQuery.data?.data
          if (!spaceSessions) {
            spaceSessions = await client.session
              .list({ space: targetSpaceID, archived: false, limit: 50 })
              .then((response) => response.data)
              .catch(() => undefined)
          }

          // Only drafts in the target project may be reused. The list still
          // covers the whole space, so scope it before the empty check.
          const reused = await findReusableDraft(
            client,
            selectDraftScopeSessions(spaceSessions ?? [], target)
          )
          if (reused) {
            saveLastProject(targetSpaceID, target.projectID)
            saveLastLocation(target.projectID, target.id)
            await prepareReusedDraft(
              client,
              reused.session,
              target,
              options,
              reused.duplicates,
              () => {
                void queryClient.invalidateQueries({ queryKey: ['sessions'] })
              }
            )
            navigate(`${spaceHomePath(targetSpaceID)}/s/${reused.session.id}`, {
              state: { compose: true } satisfies ChatComposeState,
            })
            return reused.session
          }
        }

        const session = await createSession.mutateAsync({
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
        navigate(`${spaceHomePath(targetSpaceID)}/s/${session.id}`, { state })
        return session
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
      createSession,
      location,
      modelForHarness,
      navigate,
      queryClient,
      sessionsQuery.data,
      space,
      spaceID,
    ]
  )

  return { startSession, pending: createSession.isPending || starting }
}
