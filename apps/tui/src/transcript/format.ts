import type {
  ChatSnapshot,
  ClaraModelRef,
  ClaraSessionMessage,
  ClaraSessionMessageAssistant,
  ClaraSessionMessageAssistantTool,
  ClaraSessionMessageCompaction,
  ClaraSessionMessageShell,
  ClaraSessionMessageSkill,
  ClaraSessionMessageSynthetic,
  ClaraToolContent,
} from '@clara/sdk'
import type { TranscriptLine, Verbosity } from '../types.ts'
import { renderMarkdown } from './markdown.ts'
import { formatQuestionTool, isQuestionTool } from './questions.ts'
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
  options: { verbosity: Verbosity }
): TranscriptLine[] {
  const level = LEVEL[options.verbosity]
  const messages: ClaraSessionMessage[] = [...snapshot.messages, ...snapshot.sent].sort(
    (left, right) => left.time.created - right.time.created
  )

  const lines: TranscriptLine[] = []
  for (const message of messages) {
    switch (message.type) {
      case 'user':
        lines.push(...formatUser(message.text))
        break
      case 'assistant':
        lines.push(...formatAssistant(message, level))
        break
      case 'shell':
        if (level >= 1) lines.push(formatShell(message))
        break
      case 'skill':
        if (level >= 1) lines.push(formatSkill(message))
        break
      case 'compaction':
        if (level >= 2) lines.push(formatCompaction(message))
        break
      case 'agent-switched':
        if (level >= 2) {
          lines.push({ text: `agent switched to ${message.agent}`, tone: 'system' })
        }
        break
      case 'model-switched':
        if (level >= 2) {
          lines.push({ text: `model switched to ${modelLabel(message.model)}`, tone: 'system' })
        }
        break
      case 'location-switched':
        if (level >= 2) {
          const path = message.subpath?.trim() || message.location.directory
          lines.push({ text: `location switched to ${path}`, tone: 'system' })
        }
        break
      case 'synthetic':
        lines.push(formatSynthetic(message))
        break
      case 'system':
      case 'idle':
        break
    }
  }

  return lines
}

function formatUser(text: string): TranscriptLine[] {
  const source = text.replace(/\r\n?/g, '\n')
  if (source.trim() === '') return []

  const raw = source.split('\n')
  while (raw.length > 0 && raw[raw.length - 1]!.trim() === '') raw.pop()
  return raw.map((line) => ({ text: line, tone: 'user', block: true }))
}

function formatAssistant(message: ClaraSessionMessageAssistant, level: number): TranscriptLine[] {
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

function formatTool(tool: ClaraSessionMessageAssistantTool): TranscriptLine {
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

function toolSummary(tool: ClaraSessionMessageAssistantTool): string {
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

function formatShell(message: ClaraSessionMessageShell): TranscriptLine {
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

function formatSkill(message: ClaraSessionMessageSkill): TranscriptLine {
  const detail = message.text.trim() === '' ? '' : `  ${compact(message.text, SUMMARY_WIDTH)}`
  return { text: `skill  ${message.name}${detail}`, tone: 'system' }
}

function formatCompaction(message: ClaraSessionMessageCompaction): TranscriptLine {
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

function formatSynthetic(message: ClaraSessionMessageSynthetic): TranscriptLine {
  const text = message.description?.trim() || message.text.trim() || 'synthetic input'
  return { text: `system  ${compact(text, ERROR_WIDTH)}`, tone: 'system' }
}

function shellFailed(message: ClaraSessionMessageShell): boolean {
  if (message.status === 'timeout' || message.status === 'killed') return true
  return message.status === 'exited' && typeof message.exit === 'number' && message.exit !== 0
}

function shellReason(message: ClaraSessionMessageShell): string {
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

function assistantFailed(message: ClaraSessionMessageAssistant): boolean {
  return Boolean(message.error) || message.finish === 'error'
}
