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
import { latestSessionInWorkspace } from '@/features/sessions/session-workspace'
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

export type StartSessionOptions = {
  /** A harness and model chosen in the New thread picker. */
  model?: CreateSessionInput['model']
  /** The agent resolved for the target harness. */
  agent?: string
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
   * A model belongs to the harness and workspace that saved it. A new brief in
   * another workspace must not inherit a model from a different harness or
   * machine, so an unknown pair starts on the harness default.
   */
  const modelForWorkspace = useCallback(
    (target: ClaraProjectWorkspace) => {
      const latest = latestSessionInWorkspace(sessionsQuery.data?.data ?? [], target)
      return resolveInheritedModel(
        latest?.model,
        hiddenModelsFor(readHiddenModels(), target.harnessID)
      )
    },
    [sessionsQuery.data?.data]
  )

  const startSession = useCallback(
    (nextWorkspace?: ClaraProjectWorkspace, options?: StartSessionOptions) => {
      const target = nextWorkspace ?? workspace
      const directory = target?.canonical ?? target?.directory
      if (!projectID || !target || !directory) return
      if (!isWorkspaceStartable(target)) return
      const targetAgent =
        options?.agent ??
        resolveDefaultAgent({
          settings: readDefaultAgent(target.harnessID),
          lastAgent: readLastAgent(target.harnessID),
          fallbackAgent: target.harnessID === workspace?.harnessID ? agent : undefined,
          agents: target.harnessID === workspace?.harnessID ? agentsQuery.data : undefined,
        })
      createSession.mutate(
        {
          directory,
          harnessID: target.harnessID,
          agent: targetAgent,
          model: options?.model ?? modelForWorkspace(target),
        },
        {
          onSuccess: (session) => {
            saveLastWorkspace(projectID, target.id)
            const state: ChatComposeState = { compose: true }
            navigate(`/p/${projectID}/s/${session.id}`, { state })
          },
        }
      )
    },
    [agent, agentsQuery.data, createSession, modelForWorkspace, navigate, projectID, workspace]
  )

  return { startSession, pending: createSession.isPending }
}
