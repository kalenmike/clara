import type {
  ClaraJsonValue,
  ClaraThreadMessage,
  ClaraThreadMessageAssistantTool,
  ClaraThreadMessageShell,
} from '@clara/api-contract'
import { toolArgumentText } from '@/features/chat/message-preview'
import type { TimelineItem } from '@/features/chat/timeline'
import { COMMAND_TOOLS, normalizeToolName } from '@/features/chat/tool-tone'

const MAX_CALLS = 300

type ToolCallStatus = 'preparing' | 'running' | 'completed' | 'error' | 'timeout' | 'killed'

/** The transcript position of one call. Shell messages have no tool part. */
export type ToolCallTarget = {
  messageID: string
  toolID?: string
}

export type ToolCall = ToolCallTarget & {
  id: string
  /** The shell command, or the tool name with its main argument. */
  label: string
  /** The tool name that starts the label. Absent when the label is a shell command. */
  toolName?: string
  description?: string
  status: ToolCallStatus
  /** Returned control to the model and still runs. */
  background?: boolean
  exit?: number
  started: number
  completed?: number
}

/** Every command and tool call in the thread, oldest first. */
export function buildToolCalls(messages: ClaraThreadMessage[]): {
  calls: ToolCall[]
  truncated: boolean
} {
  const calls: ToolCall[] = []

  for (const message of messages) {
    if (message.type === 'shell') {
      calls.push(shellCall(message))
      continue
    }
    if (message.type !== 'assistant') continue
    for (const part of message.content) {
      if (part.type === 'tool') calls.push(toolCall(message.id, part))
    }
  }

  const truncated = calls.length > MAX_CALLS
  return { calls: truncated ? calls.slice(-MAX_CALLS) : calls, truncated }
}

/**
 * How many calls run right now. Background work comes from the harness, so it
 * counts even when its call is not loaded. An idle thread runs no tools of its
 * own, so a tool an interrupted run left open does not count.
 */
export function countRunningCalls(
  messages: ClaraThreadMessage[],
  backgroundWork: readonly { toolID?: string }[],
  threadIdle: boolean
): number {
  const background = new Set(backgroundWork.map((work) => work.toolID))
  return messages.reduce((count, message) => {
    if (message.type === 'shell') return count + (message.status === 'running' ? 1 : 0)
    if (message.type !== 'assistant' || threadIdle) return count
    const running = message.content.filter(
      (part) =>
        part.type === 'tool' &&
        (part.state.status === 'streaming' || part.state.status === 'running') &&
        !background.has(part.id)
    )
    return count + running.length
  }, backgroundWork.length)
}

/**
 * A backgrounded call completes in the transcript as soon as it returns control
 * to the model. Show it as running while the harness still reports its work.
 */
export function applyBackgroundWork(
  calls: ToolCall[],
  runningToolIDs: ReadonlySet<string>
): ToolCall[] {
  if (runningToolIDs.size === 0) return calls
  return calls.map((call) =>
    call.status === 'completed' && call.toolID !== undefined && runningToolIDs.has(call.toolID)
      ? { ...call, status: 'running', background: true, exit: undefined, completed: undefined }
      : call
  )
}

/**
 * The transcript row that shows a call, or -1 when no row does. Answered
 * questions render as their own event row instead of a tool card.
 */
export function toolCallRowIndex(items: readonly TimelineItem[], target: ToolCallTarget): number {
  if (target.toolID !== undefined) {
    const key = `event:question:${target.toolID}`
    const question = items.findIndex((item) => item.key === key)
    if (question !== -1) return question
  }
  return items.findIndex((item) => item.type === 'message' && item.message.id === target.messageID)
}

function shellCall(message: ClaraThreadMessageShell): ToolCall {
  return {
    id: `shell:${message.id}`,
    messageID: message.id,
    label: message.command,
    status: shellStatus(message),
    exit: typeof message.exit === 'number' ? message.exit : undefined,
    started: message.time.created,
    completed: message.time.completed,
  }
}

function toolCall(messageID: string, tool: ClaraThreadMessageAssistantTool): ToolCall {
  const input = tool.state.status === 'streaming' ? {} : tool.state.input
  const command = inputString(input, 'command')
  const summary = command ?? toolArgumentText(tool)
  const description = inputString(input, 'description')
  const isCommand = command !== undefined || COMMAND_TOOLS.has(normalizeToolName(tool.name))

  return {
    id: `tool:${messageID}:${tool.id}`,
    messageID,
    toolID: tool.id,
    label: isCommand
      ? (command ?? tool.name)
      : [tool.name, summary].filter((part) => part !== undefined).join(' '),
    toolName: isCommand ? undefined : tool.name,
    description: description === summary ? undefined : description,
    status: toolStatus(tool),
    exit: tool.state.status === 'streaming' ? undefined : exitCode(tool.state.metadata),
    started: tool.time.created,
    completed: tool.time.completed,
  }
}

function inputString(input: Record<string, ClaraJsonValue>, key: string): string | undefined {
  const value = input[key]
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined
}

function exitCode(metadata: Record<string, ClaraJsonValue> | undefined): number | undefined {
  const value = metadata?.exit
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function toolStatus(tool: ClaraThreadMessageAssistantTool): ToolCallStatus {
  return tool.state.status === 'streaming' ? 'preparing' : tool.state.status
}

function shellStatus(message: ClaraThreadMessageShell): ToolCallStatus {
  if (message.status === 'running') return 'running'
  if (message.status === 'timeout') return 'timeout'
  if (message.status === 'killed') return 'killed'
  if (typeof message.exit === 'number' && message.exit !== 0) return 'error'
  return 'completed'
}
