// Fields consumed from the Codex CLI 0.180 App Server stdio protocol.
import type { ClaraJsonValue } from '@clara/api-contract'

export type CodexThread = {
  id: string
  cwd: string
  preview: string
  name: string | null
  model: string | null
  modelProvider: string
  source?: string | { subAgent?: string | { other?: string } }
  threadSource?: string | null
  reasoningEffort: string | null
  parentThreadId: string | null
  forkedFromId: string | null
  createdAt: number
  updatedAt: number
  turns: CodexTurn[]
}

export type CodexTurn = {
  id: string
  items: CodexItem[]
  status: 'inProgress' | 'completed' | 'failed' | 'interrupted'
  startedAt: number | null
  completedAt: number | null
  error: { message: string } | null
}

export type CodexInput =
  | { type: 'text'; text: string; text_elements: [] }
  | { type: 'image'; url: string }
  | { type: 'localImage'; path: string }
  | { type: 'skill'; name: string; path: string }

type Item = { id: string; startedAtMs?: number | null; completedAtMs?: number | null }
type CodexTool =
  | {
      type: 'commandExecution'
      command: string
      cwd: string
      status: string
      aggregatedOutput: string | null
      exitCode: number | null
    }
  | { type: 'fileChange'; changes: { path: string; diff: string }[]; status: string }
  | {
      type: 'mcpToolCall'
      server: string
      tool: string
      arguments: ClaraJsonValue
      status: string
      result: ClaraJsonValue
      error: { message: string } | null
    }
  | {
      type: 'collabAgentToolCall'
      tool: string
      prompt: string | null
      status: string
      receiverThreadIds: string[]
      agentsStates: ClaraJsonValue
    }
  | { type: 'webSearch'; query: string }

export type CodexItem = Item &
  (
    | { type: 'userMessage'; clientId?: string | null; content: CodexInput[] }
    | { type: 'agentMessage' | 'plan'; text: string }
    | { type: 'reasoning'; summary: string[]; content: string[] }
    | { type: 'contextCompaction' }
    | CodexTool
  )

export type CodexModel = {
  model: string
  displayName: string
  hidden: boolean
  inputModalities: string[]
  defaultReasoningEffort?: string | null
  supportedReasoningEfforts: { reasoningEffort: string }[]
}

export type CodexTokens = {
  totalTokens?: number
  inputTokens: number
  cachedInputTokens: number
  cacheWriteInputTokens?: number
  outputTokens: number
  reasoningOutputTokens: number
}
