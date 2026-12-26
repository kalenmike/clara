import type {
  ClaraModelRef,
  ClaraThreadMessage,
  ClaraThreadMessageAssistantContent,
  ClaraThreadMessageAssistantTool,
  ClaraTokenUsage,
} from '@clara/api-contract'
import type { PromptProvenance } from './provenance.ts'
import type { CodexItem, CodexTokens, CodexTurn } from './protocol.ts'

export const PROVIDER = 'codex'

export function modelRef(id: string, effort?: string | null): ClaraModelRef {
  return { id, providerID: PROVIDER, ...(effort ? { variant: effort } : {}) }
}

export function tokens(usage?: CodexTokens): ClaraTokenUsage {
  return {
    input: Math.max(0, (usage?.inputTokens ?? 0) - (usage?.cachedInputTokens ?? 0)),
    output: Math.max(0, (usage?.outputTokens ?? 0) - (usage?.reasoningOutputTokens ?? 0)),
    reasoning: usage?.reasoningOutputTokens ?? 0,
    cache: { read: usage?.cachedInputTokens ?? 0, write: usage?.cacheWriteInputTokens ?? 0 },
  }
}

export function codexError(message: string) {
  return { type: 'codex_error', message }
}

export function part(
  item: CodexItem,
  time: number,
  complete: boolean
): ClaraThreadMessageAssistantContent | undefined {
  switch (item.type) {
    case 'agentMessage':
    case 'plan':
      return { type: 'text', text: item.text }
    case 'reasoning':
      return {
        type: 'reasoning',
        text: (item.summary.length ? item.summary : item.content).join('\n\n'),
      }
    case 'commandExecution':
      return tool(
        item,
        time,
        complete,
        'bash',
        { command: item.command, cwd: item.cwd },
        item.aggregatedOutput ?? '',
        item.status,
        item.exitCode === null ? {} : { exitCode: item.exitCode }
      )
    case 'fileChange':
      return tool(
        item,
        time,
        complete,
        'apply_patch',
        { paths: item.changes.map(({ path }) => path) },
        item.changes.map(({ path, diff }) => `${path}\n${diff}`).join('\n'),
        item.status
      )
    case 'mcpToolCall':
      return tool(
        item,
        time,
        complete,
        `mcp__${item.server}__${item.tool}`,
        { arguments: item.arguments },
        item.error?.message ?? JSON.stringify(item.result),
        item.status
      )
    case 'collabAgentToolCall':
      return tool(
        item,
        time,
        complete,
        item.tool,
        { prompt: item.prompt },
        JSON.stringify(item.agentsStates),
        item.status,
        { threadIDs: item.receiverThreadIds }
      )
    case 'webSearch':
      return tool(
        item,
        time,
        complete,
        'web_search',
        { query: item.query },
        item.query,
        'completed'
      )
  }
}

function tool(
  item: CodexItem,
  time: number,
  complete: boolean,
  name: string,
  input: Extract<ClaraThreadMessageAssistantTool['state'], { status: 'running' }>['input'],
  output: string,
  status: string,
  metadata: Extract<
    ClaraThreadMessageAssistantTool['state'],
    { status: 'running' }
  >['metadata'] = {}
): ClaraThreadMessageAssistantTool {
  const content = [{ type: 'text' as const, text: output }] as const
  return {
    id: item.id,
    type: 'tool',
    name,
    executed: status !== 'declined',
    time: {
      created: item.startedAtMs ?? time,
      ...(complete ? { completed: item.completedAtMs ?? time } : {}),
    },
    state:
      !complete || status === 'inProgress'
        ? { status: 'running', input, metadata }
        : status === 'completed'
          ? { status: 'completed', input, content: [...content], metadata }
          : {
              status: 'error',
              input,
              content: [...content],
              metadata,
              error: codexError(`${name}: ${status}`),
            },
  }
}

/** The first reply keeps the native turn ID used by existing Clara history. */
export function replyID(turnID: string, followupID?: string): string {
  return followupID ? `${turnID}/reply/${followupID}` : turnID
}

export function userItemID(item: { id: string; clientId?: string | null }): string {
  return item.clientId ?? item.id
}

export function turnMessages(
  turn: CodexTurn,
  model: ClaraModelRef,
  fallback: number,
  provenance: PromptProvenance,
  guardian = false
): ClaraThreadMessage[] {
  const created = turn.startedAt == null ? fallback : turn.startedAt * 1000
  const completed = turn.completedAt == null ? undefined : turn.completedAt * 1000
  const messages: ClaraThreadMessage[] = []
  let assistant: Extract<ClaraThreadMessage, { type: 'assistant' }> | undefined
  let followupID: string | undefined
  for (const item of turn.items) {
    const time = { created: item.startedAtMs ?? item.completedAtMs ?? created }
    if (item.type === 'userMessage') {
      const id = userItemID(item)
      if (assistant) {
        assistant.finish = 'tool-calls'
        assistant.time.completed = Math.max(assistant.time.created, time.created)
        assistant = undefined
        followupID = id
      } else if (followupID) {
        followupID = id
      }
      const recorded = provenance.read(id)
      if (recorded?.type === 'synthetic') {
        messages.push({ ...recorded.payload, type: 'synthetic', id, time })
        continue
      }
      messages.push({
        type: 'user',
        id,
        origin: recorded?.origin ?? (guardian ? { kind: 'automation', label: 'Codex' } : undefined),
        ...(guardian && !recorded ? { metadata: { codexGuardian: true } } : {}),
        text: item.content
          .flatMap((input) => (input.type === 'text' ? [input.text] : []))
          .join('\n'),
        time,
      })
      continue
    }
    if (item.type === 'contextCompaction') {
      messages.push({
        type: 'compaction',
        id: item.id,
        status: 'completed',
        reason: 'auto',
        summary: 'Context compacted',
        time,
      })
      continue
    }
    const content = part(
      item,
      time.created,
      turn.status !== 'inProgress' || item.completedAtMs != null
    )
    if (!content) continue
    if (!assistant) {
      assistant = {
        id: replyID(turn.id, followupID),
        type: 'assistant',
        agent: guardian ? 'Guardian review' : 'Codex',
        ...(guardian ? { metadata: { codexGuardian: true } } : {}),
        model,
        time: { ...time, completed },
        content: [],
      }
      messages.push(assistant)
    }
    assistant.content.push(content)
  }
  if (assistant && turn.status === 'failed') {
    assistant.finish = 'error'
    assistant.error = codexError(turn.error?.message ?? 'Codex turn failed')
  } else if (assistant && turn.status === 'completed') {
    assistant.finish = 'stop'
  } else if (!assistant && turn.status === 'failed') {
    messages.push({
      id: replyID(turn.id, followupID),
      type: 'assistant',
      agent: guardian ? 'Guardian review' : 'Codex',
      ...(guardian ? { metadata: { codexGuardian: true } } : {}),
      model,
      time: { created, ...(completed === undefined ? {} : { completed }) },
      content: [],
      finish: 'error',
      error: codexError(turn.error?.message ?? 'Codex turn failed'),
    })
  }
  return messages
}
