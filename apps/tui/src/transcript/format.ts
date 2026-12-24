import type {
  ChatSnapshot,
  ClaraModelRef,
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantTool,
  ClaraThreadMessageCompaction,
  ClaraThreadMessageShell,
  ClaraThreadMessageSkill,
  ClaraThreadMessageSynthetic,
  ClaraThreadMessageUser,
  ClaraToolContent,
} from '@clara/sdk'
import { messageOrigin, messageOriginName, readBackgroundTask } from '@clara/sdk'
import type { AnsweredQuestion, TranscriptLine, Verbosity } from '../types.ts'
import { renderMarkdown } from './markdown.ts'
import {
  answeredQuestionSignature,
  completedQuestionSignatures,
  formatAnsweredQuestion,
  formatQuestionTool,
  isQuestionTool,
} from './questions.ts'
import { truncate } from './wrap.ts'

/** Fixed compact widths; the component still wraps to the terminal width. */
const SUMMARY_WIDTH = 160
const REASONING_WIDTH = 180
const ERROR_WIDTH = 200

const LEVEL: Record<Verbosity, number> = {
  focus: 0,
  activity: 1,
  debug: 2,
}

/**
 * Turn a chat snapshot into terminal transcript lines. The formatter decides
 * what a verbosity level shows; the component owns width, color, and scrolling.
 */
export function formatTranscript(
  snapshot: ChatSnapshot,
  options: { verbosity: Verbosity; answeredQuestions?: readonly AnsweredQuestion[] }
): TranscriptLine[] {
  const level = LEVEL[options.verbosity]
  const messages: ClaraThreadMessage[] = [...snapshot.messages, ...snapshot.sent].sort(
    (left, right) => left.time.created - right.time.created
  )

  const entries: Array<{ time: number; order: number; lines: TranscriptLine[] }> = []
  messages.forEach((message, index) => {
    const lines = formatMessage(message, level)
    if (lines.length > 0) {
      entries.push({ time: message.time.created, order: index, lines: padUserBlock(lines) })
    }
  })

  const localAnswers = visibleAnsweredQuestions(messages, options.answeredQuestions ?? [])
  localAnswers.forEach((record, index) => {
    entries.push({
      time: record.time,
      order: messages.length + index,
      lines: padUserBlock(formatAnsweredQuestion(record)),
    })
  })

  entries.sort((left, right) => left.time - right.time || left.order - right.order)
  if (entries.length === 0) return []

  const lines: TranscriptLine[] = [TRANSCRIPT_GAP]
  for (const entry of entries) {
    lines.push(...entry.lines, TRANSCRIPT_GAP)
  }
  return lines
}

const TRANSCRIPT_GAP: TranscriptLine = { text: '', tone: 'dim' }

/** One filled row of vertical padding inside a user block. */
const USER_BLOCK_PAD_ROW: TranscriptLine = { text: '', tone: 'user', block: true }

/** Give filled user blocks their top and bottom padding. */
function padUserBlock(lines: TranscriptLine[]): TranscriptLine[] {
  if (lines.length === 0 || !lines.every((line) => line.block)) return lines
  return [USER_BLOCK_PAD_ROW, ...lines, USER_BLOCK_PAD_ROW]
}

function formatMessage(message: ClaraThreadMessage, level: number): TranscriptLine[] {
  switch (message.type) {
    case 'user':
      return formatInput(message)
    case 'assistant':
      return formatAssistant(message, level)
    case 'shell':
      return level >= 1 ? [formatShell(message)] : []
    case 'skill':
      return level >= 1 ? [formatSkill(message)] : []
    case 'compaction':
      return level >= 2 ? [formatCompaction(message)] : []
    case 'agent-switched':
      return level >= 2 ? [{ text: `agent switched to ${message.agent}`, tone: 'system' }] : []
    case 'model-switched':
      return level >= 2
        ? [{ text: `model switched to ${modelLabel(message.model)}`, tone: 'system' }]
        : []
    case 'location-switched':
      if (level < 2) return []
      return [
        {
          text: `location switched to ${message.subpath?.trim() || message.location.directory}`,
          tone: 'system',
        },
      ]
    case 'synthetic':
      return formatSynthetic(message, level)
    case 'system':
    case 'idle':
      return []
  }
}

const LOCAL_ANSWER_MATCH_MS = 120_000

/** Keep local answers that a completed question tool has not already logged. */
function visibleAnsweredQuestions(
  messages: readonly ClaraThreadMessage[],
  records: readonly AnsweredQuestion[]
): AnsweredQuestion[] {
  if (records.length === 0) return []
  const completed = completedQuestionSignatures(messages)
  return records.filter((record) => {
    const signature = answeredQuestionSignature(record)
    return !completed.some(
      (entry) =>
        entry.signature === signature && Math.abs(entry.time - record.time) <= LOCAL_ANSWER_MATCH_MS
    )
  })
}

/** The person's prompts fill a block; anyone else's name their sender. */
function formatInput(message: ClaraThreadMessageUser): TranscriptLine[] {
  const origin = messageOrigin(message)
  if (!origin || origin.kind === 'user') return formatUser(message.text)
  const name = messageOriginName(origin).toLowerCase()
  const text = message.text.trim()
  if (!text) return []
  return [
    { text: origin.label ? `${name} · ${origin.label}` : name, tone: 'system' },
    ...text.split(/\r?\n/).map((line) => ({ text: line, tone: 'system' as const })),
  ]
}

function formatUser(text: string): TranscriptLine[] {
  const source = text.replace(/\r\n?/g, '\n')
  if (source.trim() === '') return []

  const raw = source.split('\n')
  while (raw.length > 0 && raw[raw.length - 1]!.trim() === '') raw.pop()
  return raw.map((line) => ({ text: line, tone: 'user', block: true }))
}

function formatAssistant(message: ClaraThreadMessageAssistant, level: number): TranscriptLine[] {
  const lines: TranscriptLine[] = []

  for (const part of message.content) {
    if (part.type === 'text') {
      for (const line of renderMarkdown(part.text)) {
        lines.push({
          text: line.text,
          tone: line.tone === 'dim' ? 'dim' : 'assistant',
          bold: line.bold,
        })
      }
      continue
    }

    if (part.type === 'reasoning') {
      if (level >= 1 && part.text.trim() !== '') {
        lines.push({ text: `thinking  ${compact(part.text, REASONING_WIDTH)}`, tone: 'dim' })
      }
      continue
    }

    if (isQuestionTool(part)) {
      lines.push(...formatQuestionTool(part))
      continue
    }

    if (level >= 1 || part.state.status === 'error') {
      lines.push(formatTool(part))
    }
  }

  if (assistantFailed(message)) {
    lines.push({
      text: message.error
        ? `error  ${compact(message.error.message, ERROR_WIDTH)}`
        : 'error  the response failed',
      tone: 'error',
    })
  }

  return lines
}

function formatTool(tool: ClaraThreadMessageAssistantTool): TranscriptLine {
  const state = tool.state
  const summary = toolSummary(tool)

  if (state.status === 'error') {
    const detail = summary === '' ? '' : `  ${summary}`
    return {
      text: `${tool.name}${detail} · error: ${compact(state.error.message, SUMMARY_WIDTH)}`,
      tone: 'error',
    }
  }

  const detail = summary === '' ? '' : `  ${summary}`
  return { text: `${tool.name}${detail} · ${state.status}`, tone: 'dim' }
}

function toolSummary(tool: ClaraThreadMessageAssistantTool): string {
  const state = tool.state

  if (state.status === 'streaming') {
    return compact(state.input, SUMMARY_WIDTH)
  }

  for (const key of [
    'command',
    'path',
    'filePath',
    'pattern',
    'query',
    'url',
    'description',
    'name',
  ]) {
    const value = state.input[key]
    if (typeof value === 'string' && value.trim() !== '') {
      return compact(value, SUMMARY_WIDTH)
    }
  }

  const first = Object.values(state.input).find(
    (value): value is string => typeof value === 'string' && value.trim() !== ''
  )
  if (first) return compact(first, SUMMARY_WIDTH)

  if (state.status === 'completed' || state.status === 'error') {
    const output = contentText(state.content)
    if (output !== '') return compact(output, SUMMARY_WIDTH)
  }

  return ''
}

function formatShell(message: ClaraThreadMessageShell): TranscriptLine {
  const failed = shellFailed(message)
  const suffix = failed
    ? ` · ${shellReason(message)}`
    : message.status === 'running'
      ? ' · running'
      : ''
  return {
    text: `$ ${compact(message.command, SUMMARY_WIDTH)}${suffix}`,
    tone: failed ? 'error' : 'dim',
  }
}

function formatSkill(message: ClaraThreadMessageSkill): TranscriptLine {
  const detail = message.text.trim() === '' ? '' : `  ${compact(message.text, SUMMARY_WIDTH)}`
  return { text: `skill  ${message.name}${detail}`, tone: 'system' }
}

function formatCompaction(message: ClaraThreadMessageCompaction): TranscriptLine {
  if (message.status === 'failed') {
    return {
      text: `compaction failed (${message.reason}) · ${compact(message.error.message, ERROR_WIDTH)}`,
      tone: 'error',
    }
  }
  if (message.status === 'completed') {
    return { text: `compaction completed (${message.reason})`, tone: 'dim' }
  }
  return { text: `compaction running (${message.reason})`, tone: 'dim' }
}

function formatSynthetic(message: ClaraThreadMessageSynthetic, level: number): TranscriptLine[] {
  const task = readBackgroundTask(message)
  const origin = messageOrigin(message)
  if (origin && !task && level < 1) return []
  const text = message.description?.trim() || message.text.trim() || 'synthetic input'
  const sender = task ? 'task' : origin ? (origin.label ?? messageOriginName(origin)) : 'system'
  return [
    {
      text: `${sender.toLowerCase()}  ${compact(text, ERROR_WIDTH)}`,
      tone: task?.status === 'failed' ? 'error' : 'system',
    },
  ]
}

function shellFailed(message: ClaraThreadMessageShell): boolean {
  if (message.status === 'timeout' || message.status === 'killed') return true
  return message.status === 'exited' && typeof message.exit === 'number' && message.exit !== 0
}

function shellReason(message: ClaraThreadMessageShell): string {
  if (message.status === 'timeout' || message.status === 'killed') return message.status
  if (typeof message.exit === 'number' && message.exit !== 0) return `exit ${message.exit}`
  return 'error'
}

function contentText(content: readonly ClaraToolContent[] | undefined): string {
  if (!content) return ''
  return content
    .filter((item): item is Extract<ClaraToolContent, { type: 'text' }> => item.type === 'text')
    .map((item) => item.text)
    .join(' ')
}

function compact(text: string, width: number): string {
  return truncate(text.replace(/\s+/g, ' ').trim(), width)
}

function modelLabel(model: ClaraModelRef): string {
  return model.id.startsWith(`${model.providerID}/`) ? model.id : `${model.providerID}/${model.id}`
}

function assistantFailed(message: ClaraThreadMessageAssistant): boolean {
  return Boolean(message.error) || message.finish === 'error'
}
