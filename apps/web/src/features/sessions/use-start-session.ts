import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import type {
  ClaraProjectWorkspace,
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
import { isWorkspaceStartable } from '@/features/projects/project-workspaces'
import { inspectEmptyDraft, selectEmptyDraftCandidates } from '@/features/sessions/empty-draft'
import { latestSessionForHarness } from '@/features/sessions/session-workspace'
import {
  useCreateSession,
  useSessions,
  type CreateSessionInput,
} from '@/features/sessions/use-sessions'
import type { ClaraClient } from '@clara/sdk'
import { readDraft, saveLastWorkspace } from '@/lib/storage'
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
  /** Start in this project instead of the route's project, for a composer tab. */
  projectID?: string
  /** Unsent composer text carried into the new session. */
  draftText?: string
  /** Unsent attachments carried into the new session. */
  draftFiles?: PromptFile[]
}

type ReusedDraft = {
  session: ClaraSession
  duplicates: ClaraSession[]
}

/** Guard creation across New buttons on different screens for the same project. */
const startingProjects = new Set<string>()

/**
 * Find an existing empty draft in the project and confirm it with the harness.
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
  target: ClaraProjectWorkspace,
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
  projectID,
  workspace,
  agent,
}: {
  projectID: string | undefined
  workspace: ClaraProjectWorkspace | null | undefined
  /** Latest session's agent, used when no default has been chosen yet. */
  agent?: CreateSessionInput['agent']
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { client } = useClaraConnection()
  const createSession = useCreateSession()
  const agentsQuery = useAgents(workspace?.harnessID)
  const sessionsQuery = useSessions(projectID ?? null, '', Boolean(projectID && workspace))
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
    async (nextWorkspace?: ClaraProjectWorkspace, options?: StartSessionOptions) => {
      const target = nextWorkspace ?? workspace
      const directory = target?.canonical ?? target?.directory
      const targetProjectID = options?.projectID ?? projectID
      if (!targetProjectID || !target || !directory) return undefined
      if (!isWorkspaceStartable(target)) return undefined
      if (startingProjects.has(targetProjectID)) return undefined

      const targetAgent =
        options?.agent ??
        resolveDefaultAgent({
          settings: readDefaultAgent(target.harnessID),
          lastAgent: readLastAgent(target.harnessID),
          fallbackAgent: target.harnessID === workspace?.harnessID ? agent : undefined,
          agents: target.harnessID === workspace?.harnessID ? agentsQuery.data : undefined,
        })

      startingProjects.add(targetProjectID)
      setStarting(true)

      try {
        // A composer handoff asks for a specific harness and carries its text,
        // so it keeps the create path instead of reusing a draft elsewhere.
        const reuseAllowed =
          client != null &&
          (!options?.projectID || options.projectID === projectID) &&
          options?.draftText === undefined &&
          options?.draftFiles === undefined

        if (reuseAllowed) {
          // A cold start has not loaded the list yet. Read it before creating so
          // an old empty draft is still found instead of adding another one.
          let projectSessions = sessionsQuery.data?.data
          if (!projectSessions) {
            projectSessions = await client.session
              .list({ project: targetProjectID, archived: false, limit: 50 })
              .then((response) => response.data)
              .catch(() => undefined)
          }

          const reused = await findReusableDraft(client, projectSessions ?? [])
          if (reused) {
            saveLastWorkspace(targetProjectID, target.id)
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
            navigate(`/p/${targetProjectID}/s/${reused.session.id}`, {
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
        saveLastWorkspace(targetProjectID, target.id)
        const state: ChatComposeState = {
          compose: true,
          ...(options?.draftText !== undefined ? { draftText: options.draftText } : {}),
          ...(options?.draftFiles !== undefined ? { draftFiles: options.draftFiles } : {}),
        }
        navigate(`/p/${targetProjectID}/s/${session.id}`, { state })
        return session
      } catch {
        return undefined
      } finally {
        startingProjects.delete(targetProjectID)
        setStarting(false)
      }
    },
    [
      agent,
      agentsQuery.data,
      client,
      createSession,
      modelForHarness,
      navigate,
      projectID,
      queryClient,
      sessionsQuery.data,
      workspace,
    ]
  )

  return { startSession, pending: createSession.isPending || starting }
}
