import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  planMetadata,
  type ClaraJsonValue,
  type ClaraThreadMessage,
  type ClaraThreadMessageAssistant,
  type ClaraThreadMessageAssistantTool,
  type ClaraTokenUsage,
} from '@clara/api-contract'
import {
  classifyInjected,
  commandText,
  readCommandEnvelope,
  readLocalCommandOutput,
  readSkillInstructions,
  readTaskNotification,
  stripNonUserPrefix,
} from './injected.ts'
import { emptyTokens, type SyntheticRecord } from './store.ts'
import { TaskList } from './task-list.ts'

export type TranscriptEntry = Record<string, unknown> & {
  type?: string
  subtype?: string
  uuid?: string
  parentUuid?: string | null
  timestamp?: string
  message?: unknown
  isSidechain?: boolean
  isMeta?: boolean
  isCompactSummary?: boolean
  /** Provenance Claude Code records on user-role entries. */
  origin?: unknown
  promptSource?: unknown
}

export type TranscriptUsage = {
  cost: number
  tokens: ClaraTokenUsage
  model?: string
}

type RawMessage = {
  id?: string
  model?: string
  role?: string
  content?: unknown
  stop_reason?: string | null
  usage?: Record<string, unknown>
}

type RawBlock = {
  type?: string
  text?: string
  thinking?: string
  id?: string
  name?: string
  input?: unknown
  tool_use_id?: string
  content?: unknown
  is_error?: boolean
  source?: { type?: string; media_type?: string; data?: string }
  title?: string | null
}

const SYSTEM_REMINDER = /<system-reminder>([\s\S]*?)<\/system-reminder>/gi

export function claudeProjectsDirectory(
  authProjectsDirectory?: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  if (authProjectsDirectory) return authProjectsDirectory
  const configDirectory = env.CLAUDE_CONFIG_DIR?.trim() || join(homedir(), '.claude')
  return join(configDirectory, 'projects')
}

function encodeProjectDirectory(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-')
}

/** Find the JSONL transcript, falling back to a scan when the encoded name differs. */
export function findTranscript(
  projectsDirectory: string,
  directory: string,
  sessionId: string
): string | undefined {
  const direct = join(projectsDirectory, encodeProjectDirectory(directory), `${sessionId}.jsonl`)
  if (existsSync(direct)) return direct
  try {
    for (const entry of readdirSync(projectsDirectory)) {
      const candidate = join(projectsDirectory, entry, `${sessionId}.jsonl`)
      if (existsSync(candidate)) return candidate
    }
  } catch {
    // The Claude config directory may not exist yet.
  }
  return undefined
}

export function readTranscript(path: string): TranscriptEntry[] {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    return []
  }
  const entries: TranscriptEntry[] = []
  for (const line of text.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        entries.push(parsed as TranscriptEntry)
      }
    } catch {
      // A partial trailing line is normal while a turn is being written.
    }
  }
  return entries
}

export function transcriptUsage(entries: TranscriptEntry[]): TranscriptUsage {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index]
    if (entry?.type !== 'result') continue
    const cost = numberOf(entry.total_cost_usd)
    const usage = recordOf(entry.usage)
    if (cost !== undefined || usage) {
      return {
        cost: cost ?? 0,
        tokens: usageTokens(usage),
      }
    }
  }

  // Claude Code writes one transcript entry per content block, each repeating
  // the response's usage, so count every API message ID once (last wins).
  const perMessage = new Map<string, ClaraTokenUsage>()
  let model: string | undefined
  entries.forEach((entry, index) => {
    if (entry.type !== 'assistant') return
    const message = entry.message as RawMessage | undefined
    if (!message) return
    if (message.usage) perMessage.set(message.id || `entry:${index}`, usageTokens(message.usage))
    if (typeof message.model === 'string') model = message.model
  })
  const tokens = emptyTokens()
  for (const next of perMessage.values()) {
    tokens.input += next.input
    tokens.output += next.output
    tokens.reasoning += next.reasoning
    tokens.cache.read += next.cache.read
    tokens.cache.write += next.cache.write
  }
  return { cost: 0, tokens, ...(model ? { model } : {}) }
}

/**
 * Map Claude's transcript entries to Clara messages. Tool results are folded
 * into the assistant tool part that requested them, and sidechain content is
 * skipped because a subagent has its own thread. `synthetics`
 * holds what Clara recorded about its own synthetic inputs, by entry UUID.
 * `tasks` ends up holding the agent's current task list.
 */
export function mapTranscript(
  entries: TranscriptEntry[],
  fallbackStart: number,
  providerID: string,
  synthetics: Record<string, SyntheticRecord> = {},
  tasks = new TaskList()
): ClaraThreadMessage[] {
  const messages: ClaraThreadMessage[] = []
  const tools = new Map<
    string,
    { message: ClaraThreadMessageAssistant; part: ClaraThreadMessageAssistantTool }
  >()
  /** Names of the commands the person ran, by entry UUID. */
  const commands = new Map<string, string>()
  let clock = fallbackStart
  let index = 0
  /**
   * The SDK emits one assistant message per completed content block, all
   * sharing the Anthropic API message ID. Keep those blocks in one Clara step
   * so a reload matches the live stream.
   */
  let lastAssistant:
    | {
        id: string
        message: ClaraThreadMessageAssistant
        pushed: boolean
      }
    | undefined

  const userIDs = new Set(entries.flatMap((entry) => (entry.type === 'user' ? [entry.uuid] : [])))
  for (const source of entries) {
    index += 1
    const steered = steeredPrompt(source)
    if (steered && userIDs.has(steered.uuid)) continue
    const entry = steered ?? source
    const time = timestampOf(entry.timestamp) ?? clock + 1
    clock = Math.max(clock, time)

    if (entry.isSidechain === true) continue

    if (entry.type === 'assistant') {
      const message = entry.message as RawMessage | undefined
      if (!message) continue
      const id = assistantMessageID(message, entry, index)
      const transcriptID = typeof entry.uuid === 'string' ? entry.uuid : undefined

      let assistant: ClaraThreadMessageAssistant
      if (lastAssistant?.id === id) {
        assistant = lastAssistant.message
        assistant.time = { ...assistant.time, completed: time }
        if (transcriptID) {
          assistant.native = { ...(assistant.native ?? {}), transcriptID }
        }
      } else {
        assistant = {
          id,
          type: 'assistant',
          time: { created: time, completed: time },
          agent: 'claude',
          model: {
            id: typeof message.model === 'string' && message.model ? message.model : 'default',
            providerID,
          },
          content: [],
          ...(transcriptID ? { native: { transcriptID } } : {}),
        }
        lastAssistant = {
          id,
          message: assistant,
          pushed: false,
        }
      }

      if (message.stop_reason) assistant.finish = finishOf(message.stop_reason)
      if (message.usage) assistant.tokens = usageTokens(message.usage)
      if (typeof message.model === 'string' && message.model) {
        assistant.model = { id: message.model, providerID }
      }
      appendAssistantBlocks(assistant, message.content, time, tools)
      for (const block of blocksOf(message.content)) {
        if (block.type === 'tool_use' && block.id && block.name) {
          tasks.called(block.id, block.name, block.input)
        }
      }

      if (!lastAssistant.pushed && assistant.content.length > 0) {
        messages.push(assistant)
        lastAssistant.pushed = true
      }
      continue
    }

    if (entry.type === 'system' && entry.subtype === 'compact_boundary') {
      const metadata = recordOf(entry.compactMetadata) ?? recordOf(entry.compact_metadata)
      const trigger = metadata?.trigger === 'manual' ? 'manual' : 'auto'
      messages.push({
        id: typeof entry.uuid === 'string' ? entry.uuid : `compaction-${index}`,
        type: 'compaction',
        time: { created: time },
        status: 'completed',
        reason: trigger,
        summary: typeof entry.summary === 'string' ? entry.summary : '',
      })
      continue
    }

    if (entry.type !== 'user') continue
    // A steered prompt can land between two blocks of one response.
    if (!steered) lastAssistant = undefined
    const message = entry.message as RawMessage | undefined
    const content = message?.content
    const text: string[] = []
    const files: NonNullable<Extract<ClaraThreadMessage, { type: 'user' }>['files']> = []
    let sawToolResult = false

    for (const block of blocksOf(content)) {
      if (block.type === 'tool_result' && block.tool_use_id) {
        sawToolResult = true
        completeTool(tools.get(block.tool_use_id), block, time, tasks)
      } else if (block.type === 'text' && typeof block.text === 'string') {
        text.push(block.text)
      } else if (
        (block.type === 'image' || block.type === 'document') &&
        (block.source?.type === 'base64' || block.source?.type === 'text') &&
        block.source.data &&
        block.source.media_type
      ) {
        const { type, data, media_type: mime } = block.source
        files.push({
          data: type === 'text' ? Buffer.from(data).toString('base64') : data,
          mime,
          source: { type: 'inline' },
          ...(block.title ? { name: block.title } : {}),
        })
      }
    }

    const raw = text.join('\n')
    const uuid = typeof entry.uuid === 'string' ? entry.uuid : undefined

    if (!sawToolResult && entry.isCompactSummary === true) {
      const last = messages.at(-1)
      if (last?.type === 'compaction' && last.status === 'completed' && !last.summary) {
        last.summary = raw.trim()
      } else {
        messages.push({
          id: uuid ?? `compaction-${index}`,
          type: 'compaction',
          time: { created: time },
          status: 'completed',
          reason: 'auto',
          summary: raw.trim(),
        })
      }
      continue
    }

    const own = uuid ? synthetics[uuid] : undefined
    if (uuid && own) {
      messages.push({
        id: uuid,
        type: 'synthetic',
        time: { created: time },
        text: stripNonUserPrefix(raw),
        ...own,
      })
      continue
    }

    const command = sawToolResult ? undefined : readCommandEnvelope(entry, raw)
    if (command) {
      if (uuid) commands.set(uuid, command.name)
      messages.push({
        id: uuid ?? `user-${index}`,
        type: 'user',
        time: { created: time },
        text: commandText(command),
        metadata: { command },
        ...(files.length > 0 ? { files } : {}),
      })
      continue
    }

    const output = sawToolResult ? undefined : readLocalCommandOutput(entry, raw)
    if (output !== undefined) {
      if (output) {
        messages.push({
          id: uuid ?? `synthetic-${index}`,
          type: 'synthetic',
          time: { created: time },
          text: output,
          origin: { kind: 'harness' },
        })
      }
      continue
    }

    // A skill the person ran loads as the entry right after its command. One
    // the model loads already has a tool call, so it stays an untagged notice.
    const skill =
      entry.isMeta === true && entry.parentUuid ? commands.get(entry.parentUuid) : undefined
    const instructions = skill ? readSkillInstructions(raw) : undefined
    if (skill && instructions !== undefined) {
      messages.push({
        id: uuid ?? `skill-${index}`,
        type: 'skill',
        time: { created: time },
        skill,
        name: skill,
        text: instructions,
      })
      continue
    }

    const injected = sawToolResult ? undefined : classifyInjected(entry, raw)
    if (injected?.as === 'background-task') {
      messages.push({
        id: uuid ?? `synthetic-${index}`,
        type: 'synthetic',
        time: { created: time },
        origin: { kind: 'harness' },
        ...readTaskNotification(raw, (toolUseID) => commandOf(tools.get(toolUseID)?.part)),
      })
      continue
    }

    const { text: visible, reminders } = splitSystemReminders(injected?.text ?? raw)
    if (sawToolResult && !visible.trim() && files.length === 0) continue
    if (!visible.trim() && files.length === 0) {
      if (reminders.length > 0) {
        messages.push({
          id: typeof entry.uuid === 'string' ? entry.uuid : `synthetic-${index}`,
          type: 'synthetic',
          time: { created: time },
          text: reminders
            .map((reminder) => `<system-reminder>${reminder}</system-reminder>`)
            .join('\n'),
          description: 'System reminder',
        })
      }
      continue
    }

    if (injected?.as === 'notice') {
      messages.push({
        id: uuid ?? `synthetic-${index}`,
        type: 'synthetic',
        time: { created: time },
        text: visible,
        origin: injected.origin,
      })
      continue
    }

    if (!injected && entry.isMeta === true) {
      messages.push({
        id: typeof entry.uuid === 'string' ? entry.uuid : `synthetic-${index}`,
        type: 'synthetic',
        time: { created: time },
        text: visible,
      })
      continue
    }

    messages.push({
      id: typeof entry.uuid === 'string' ? entry.uuid : `user-${index}`,
      type: 'user',
      time: { created: time },
      text: visible,
      ...(injected ? { origin: injected.origin } : {}),
      ...(files.length > 0 ? { files } : {}),
    })
  }

  return messages
}

/**
 * A prompt sent during a run is recorded as an attachment instead of a user
 * entry. Read it as the user entry it stands for, under the ID Clara sent.
 */
function steeredPrompt(entry: TranscriptEntry): TranscriptEntry | undefined {
  if (entry.type !== 'attachment') return undefined
  const attachment = recordOf(entry.attachment)
  if (attachment?.type !== 'queued_command' || attachment.commandMode !== 'prompt') return undefined
  const uuid = typeof attachment.source_uuid === 'string' ? attachment.source_uuid : entry.uuid
  return {
    type: 'user',
    ...(uuid ? { uuid } : {}),
    ...(entry.timestamp ? { timestamp: entry.timestamp } : {}),
    ...(entry.isSidechain ? { isSidechain: true } : {}),
    ...(attachment.isMeta === true ? { isMeta: true } : {}),
    ...(attachment.origin ? { origin: attachment.origin } : {}),
    promptSource: 'queued',
    message: { role: 'user', content: attachment.prompt },
  }
}

function assistantMessageID(message: RawMessage, entry: TranscriptEntry, index: number): string {
  if (typeof message.id === 'string' && message.id) return message.id
  if (typeof entry.uuid === 'string') return entry.uuid
  return `assistant-${index}`
}

function appendAssistantBlocks(
  assistant: ClaraThreadMessageAssistant,
  content: unknown,
  time: number,
  tools: Map<
    string,
    { message: ClaraThreadMessageAssistant; part: ClaraThreadMessageAssistantTool }
  >
): void {
  for (const block of blocksOf(content)) {
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      assistant.content.push({ type: 'text', text: block.text })
    } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
      assistant.content.push({
        type: 'reasoning',
        text: block.thinking,
        time: { created: time },
      })
    } else if (block.type === 'tool_use' && block.id && block.name) {
      const part: ClaraThreadMessageAssistantTool = {
        type: 'tool',
        id: block.id,
        name: block.name,
        executed: true,
        state: { status: 'running', input: jsonRecordOf(block.input), metadata: {} },
        time: { created: time, ran: time },
      }
      assistant.content.push(part)
      tools.set(block.id, { message: assistant, part })
    }
  }
}

/** The command line of a tool call, when it has one. */
function commandOf(part: ClaraThreadMessageAssistantTool | undefined): string | undefined {
  const input = recordOf(part?.state.input)
  return typeof input?.command === 'string' ? input.command : undefined
}

function completeTool(
  owner:
    { message: ClaraThreadMessageAssistant; part: ClaraThreadMessageAssistantTool } | undefined,
  block: RawBlock,
  time: number,
  tasks: TaskList
): void {
  if (!owner) return
  const text = toolResultText(block.content)
  owner.part.time = { ...owner.part.time, completed: time }
  if (block.is_error === true) {
    owner.part.state = {
      status: 'error',
      input: jsonRecordOf(owner.part.state.status === 'running' ? owner.part.state.input : {}),
      error: { type: 'tool_error', message: text || 'The tool failed' },
      ...(text ? { content: [{ type: 'text' as const, text }] } : {}),
    }
  } else {
    const plan = tasks.completed(owner.part.id, text)
    owner.part.state = {
      status: 'completed',
      input: jsonRecordOf(owner.part.state.status === 'running' ? owner.part.state.input : {}),
      content: [{ type: 'text', text }],
      metadata: plan ? planMetadata(plan) : {},
    }
  }
}

function splitSystemReminders(text: string): { text: string; reminders: string[] } {
  const reminders: string[] = []
  const visible = text.replace(SYSTEM_REMINDER, (_match, inner: string) => {
    const value = inner.trim()
    if (value) reminders.push(value)
    return ''
  })
  return { text: visible.trim(), reminders }
}

function blocksOf(content: unknown): RawBlock[] {
  if (typeof content === 'string') return [{ type: 'text', text: content }]
  if (!Array.isArray(content)) return []
  return content.filter(
    (block): block is RawBlock =>
      Boolean(block) && typeof block === 'object' && !Array.isArray(block)
  )
}

function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content
  return blocksOf(content)
    .map((block) => (block.type === 'text' && typeof block.text === 'string' ? block.text : ''))
    .filter(Boolean)
    .join('\n')
}

function usageTokens(usage: Record<string, unknown> | undefined): ClaraTokenUsage {
  return {
    input: numberOf(usage?.input_tokens) ?? 0,
    output: numberOf(usage?.output_tokens) ?? 0,
    reasoning: numberOf(usage?.thinking_tokens) ?? 0,
    cache: {
      read: numberOf(usage?.cache_read_input_tokens) ?? 0,
      write: numberOf(usage?.cache_creation_input_tokens) ?? 0,
    },
  }
}

function finishOf(reason: string): 'stop' | 'length' | 'tool-calls' | 'content-filter' | 'unknown' {
  switch (reason) {
    case 'end_turn':
    case 'stop_sequence':
      return 'stop'
    case 'tool_use':
    case 'pause_turn':
      return 'tool-calls'
    case 'max_tokens':
      return 'length'
    case 'refusal':
      return 'content-filter'
    default:
      return 'unknown'
  }
}

function timestampOf(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function jsonRecordOf(value: unknown): Record<string, ClaraJsonValue> {
  return (recordOf(value) ?? {}) as Record<string, ClaraJsonValue>
}
