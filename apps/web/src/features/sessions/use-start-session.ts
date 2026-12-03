import { useCallback } from 'react'
import { useNavigate } from 'react-router'
import type { ClaraProjectWorkspace } from '@clara/api-contract'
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
import { latestSessionForHarness } from '@/features/sessions/session-workspace'
import {
  useCreateSession,
  useSessions,
  type CreateSessionInput,
} from '@/features/sessions/use-sessions'
import { saveLastWorkspace } from '@/lib/storage'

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
  const createSession = useCreateSession()
  const agentsQuery = useAgents(workspace?.harnessID)
  const sessionsQuery = useSessions(projectID ?? null, '', Boolean(projectID && workspace))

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
      const targetAgent =
        options?.agent ??
        resolveDefaultAgent({
          settings: readDefaultAgent(target.harnessID),
          lastAgent: readLastAgent(target.harnessID),
          fallbackAgent: target.harnessID === workspace?.harnessID ? agent : undefined,
          agents: target.harnessID === workspace?.harnessID ? agentsQuery.data : undefined,
        })

      try {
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
      }
    },
    [agent, agentsQuery.data, createSession, modelForHarness, navigate, projectID, workspace]
  )

  return { startSession, pending: createSession.isPending }
}
