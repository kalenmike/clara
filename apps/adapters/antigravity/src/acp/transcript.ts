import type {
  ClaraModelRef,
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantTool,
} from '@clara/api-contract'
import { hashPrompt, type StoredPrompt, type ThreadRecord } from '../store.ts'
import { toolContent, toolError, toolInput, toolMetadata } from './tools.ts'
import type { AcpToolCall, AcpUpdate } from './types.ts'

export const AGENT = 'antigravity'

const PLAN_PREFIX = '/plan'

const COMPACT_COMMAND = /^\/compact(?:\s|$)/

export const COMPACTED = 'Context compacted'

export type PromptIdentity = Pick<StoredPrompt, 'id' | 'description' | 'metadata'> & {
  kind: 'user' | 'synthetic'
}

type PartKind = 'text' | 'reasoning'

export type TranscriptChange =
  | { type: 'step-started'; messageID: string; created: number }
  | { type: 'part-started'; kind: PartKind; messageID: string; ordinal: number }
  | { type: 'part-delta'; kind: PartKind; messageID: string; ordinal: number; delta: string }
  | { type: 'part-ended'; kind: PartKind; messageID: string; ordinal: number; text: string }
  | { type: 'tool-started'; messageID: string; tool: ClaraThreadMessageAssistantTool }
  | { type: 'tool-ended'; messageID: string; tool: ClaraThreadMessageAssistantTool }

type OpenPart = {
  messageID: string
  ordinal: number
  part: { type: PartKind; text: string }
}

/**
 * One conversation as Clara messages. Live updates and `session/load` replay
 * run through the same code, so a message has the same ID in both.
 *
 * Antigravity gives neither user messages nor tool calls an ID that survives a
 * reload. Everything the agent does after a user message is therefore one
 * assistant message, named after that user message.
 */
export class Transcript {
  readonly messages: ClaraThreadMessage[] = []
  private readonly model: ClaraModelRef
  private readonly tools = new Map<
    string,
    { messageID: string; tool: ClaraThreadMessageAssistantTool }
  >()
  /** The last Antigravity step in each assistant message: a point to fork at. */
  private readonly steps = new Map<string, string>()
  private open?: OpenPart

  constructor(model: ClaraModelRef) {
    this.model = model
  }

  /** Rebuild a conversation from the updates a session load replays. */
  static replay(
    updates: AcpUpdate[],
    model: ClaraModelRef,
    record: ThreadRecord | undefined,
    fallbackTime: number
  ): Transcript {
    const transcript = new Transcript(model)
    const prompts = record?.prompts ?? []
    let next = 0
    let time = record?.created ?? fallbackTime
    let count = 0
    let planPrefix = false
    for (const update of updates) {
      if (update.sessionUpdate !== 'user_message_chunk') {
        transcript.apply(update, time)
        continue
      }
      const block = singleContent(update)
      if (block?.type !== 'text' || typeof block.text !== 'string') continue
      // Plan mode stores its command as a separate chunk before the prompt.
      if (block.text === PLAN_PREFIX && !planPrefix) {
        planPrefix = true
        continue
      }
      const text = planPrefix ? block.text.replace(/^ /, '') : block.text
      planPrefix = false
      const hash = hashPrompt(text)
      const found = prompts.findIndex((prompt, index) => index >= next && prompt.hash === hash)
      const known = found >= 0 ? prompts[found] : undefined
      if (known) {
        next = found + 1
        time = known.created
      }
      const id = known?.id ?? `agy-u-${count}`
      if (COMPACT_COMMAND.test(text)) {
        // The summary itself is not part of the replay.
        transcript.addCompaction(id, COMPACTED, time)
      } else {
        const kind = known?.kind === 'synthetic' ? 'synthetic' : 'user'
        transcript.addUser({ ...known, id, kind }, text, time)
      }
      count += 1
    }
    transcript.finish(time)
    for (const message of transcript.messages) {
      if (message.type !== 'assistant') continue
      const reply = record?.replies[message.id]
      if (!reply) continue
      message.time = {
        created: reply.created,
        ...(reply.completed ? { completed: reply.completed } : {}),
      }
      if (reply.tokens) message.tokens = reply.tokens
      if (reply.model) message.model = reply.model
      // Replies saved before `finish` was recorded still ended normally.
      if (reply.completed) message.finish = reply.error ? 'error' : (reply.finish ?? 'stop')
      if (reply.error) message.error = { type: 'antigravity_error', message: reply.error }
    }
    return transcript
  }

  addUser(identity: PromptIdentity, text: string, created: number): TranscriptChange[] {
    const changes = this.closePart()
    this.messages.push({
      id: identity.id,
      type: identity.kind,
      text,
      ...(identity.kind === 'synthetic' && identity.description
        ? { description: identity.description }
        : {}),
      ...(identity.metadata ? { metadata: identity.metadata } : {}),
      time: { created },
    })
    return changes
  }

  addCompaction(id: string, summary: string, created: number): void {
    this.messages.push({
      id,
      type: 'compaction',
      status: 'completed',
      reason: 'manual',
      summary,
      time: { created },
    })
  }

  /** Add one agent update. Returns what changed, for the live event stream. */
  apply(update: AcpUpdate, now: number): TranscriptChange[] {
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
        return this.addText('text', update, now)
      case 'agent_thought_chunk':
        return this.addText('reasoning', update, now)
      case 'tool_call':
      case 'tool_call_update':
        return update.toolCallId ? this.addTool(update as AcpUpdate & AcpToolCall, now) : []
      default:
        return []
    }
  }

  /** Close streaming text and any tool call that never reported a result. */
  finish(now: number): TranscriptChange[] {
    const changes = this.closePart()
    for (const [id, entry] of this.tools) {
      if (entry.tool.state.status !== 'running') continue
      entry.tool.state = {
        status: 'error',
        input: entry.tool.state.input,
        error: { type: 'tool_error', message: 'The run ended before this tool finished' },
      }
      entry.tool.time.completed = now
      changes.push({ type: 'tool-ended', messageID: entry.messageID, tool: entry.tool })
      this.tools.delete(id)
    }
    return changes
  }

  assistant(messageID: string): ClaraThreadMessageAssistant | undefined {
    const message = this.messages.find((item) => item.id === messageID)
    return message?.type === 'assistant' ? message : undefined
  }

  /** Whether a tool call is still waiting for its result. */
  running(): boolean {
    return [...this.tools.values()].some(({ tool }) => tool.state.status === 'running')
  }

  toolOwner(toolCallID: string): string | undefined {
    return this.tools.get(toolCallID)?.messageID
  }

  /**
   * The step to fork after so that `messageID` and everything later is left
   * out, or undefined when Antigravity has no step there. It can only fork
   * after a finished reply, so `messageID` must follow one.
   */
  forkStep(messageID: string): string | undefined {
    const index = this.messages.findIndex((message) => message.id === messageID)
    const previous = this.messages
      .slice(0, Math.max(0, index))
      .findLast((message) => message.type !== 'compaction')
    return previous ? this.steps.get(previous.id) : undefined
  }

  has(messageID: string): boolean {
    return this.messages.some((message) => message.id === messageID)
  }

  private addText(kind: PartKind, update: AcpUpdate, now: number): TranscriptChange[] {
    const block = singleContent(update)
    if (block?.type !== 'text' || !block.text) return []
    const changes: TranscriptChange[] = []
    const message = this.reply(now, changes)
    if (update.messageId) this.steps.set(message.id, update.messageId)
    if (this.open?.messageID !== message.id || this.open.part.type !== kind) {
      changes.push(...this.closePart())
      const part = { type: kind, text: '' }
      message.content.push(part)
      this.open = { messageID: message.id, ordinal: message.content.length - 1, part }
      changes.push({
        type: 'part-started',
        kind,
        messageID: message.id,
        ordinal: this.open.ordinal,
      })
    }
    this.open.part.text += block.text
    changes.push({
      type: 'part-delta',
      kind,
      messageID: message.id,
      ordinal: this.open.ordinal,
      delta: block.text,
    })
    return changes
  }

  private addTool(call: AcpToolCall, now: number): TranscriptChange[] {
    const changes: TranscriptChange[] = []
    const { name, input } = toolInput(call)
    let entry = this.tools.get(call.toolCallId)
    if (!entry) {
      const message = this.reply(now, changes)
      changes.push(...this.closePart())
      const tool: ClaraThreadMessageAssistantTool = {
        type: 'tool',
        id: call.toolCallId,
        name,
        executed: true,
        state: { status: 'running', input, metadata: {} },
        time: { created: now },
      }
      message.content.push(tool)
      entry = { messageID: message.id, tool }
      this.tools.set(call.toolCallId, entry)
      changes.push({ type: 'tool-started', messageID: message.id, tool })
    }
    const { tool } = entry
    if (tool.state.status !== 'running') return changes
    const metadata = toolMetadata(call)
    if (call.status === 'completed') {
      tool.state = {
        status: 'completed',
        input,
        content: toolContent(call),
        ...(metadata ? { metadata } : {}),
      }
    } else if (call.status === 'failed') {
      tool.state = {
        status: 'error',
        input,
        error: { type: 'tool_error', message: toolError(call) },
        content: toolContent(call),
        ...(metadata ? { metadata } : {}),
      }
    } else {
      return changes
    }
    tool.time.completed = now
    changes.push({ type: 'tool-ended', messageID: entry.messageID, tool })
    return changes
  }

  /** The assistant message that answers the newest user message. */
  private reply(now: number, changes: TranscriptChange[]): ClaraThreadMessageAssistant {
    const last = this.messages.findLast((message) => message.type !== 'compaction')
    if (last?.type === 'assistant') return last
    const message: ClaraThreadMessageAssistant = {
      id: `agy-a-${last?.id ?? 'start'}`,
      type: 'assistant',
      agent: AGENT,
      model: this.model,
      content: [],
      time: { created: now },
    }
    this.messages.push(message)
    changes.push({ type: 'step-started', messageID: message.id, created: now })
    return message
  }

  private closePart(): TranscriptChange[] {
    const { open } = this
    if (!open) return []
    this.open = undefined
    return [
      {
        type: 'part-ended',
        kind: open.part.type,
        messageID: open.messageID,
        ordinal: open.ordinal,
        text: open.part.text,
      },
    ]
  }
}

/** Message chunks carry one block where tool calls carry a list. */
function singleContent(update: AcpUpdate): { type?: string; text?: string } | undefined {
  const content: unknown = update.content
  return typeof content === 'object' && content !== null && !Array.isArray(content)
    ? content
    : undefined
}
