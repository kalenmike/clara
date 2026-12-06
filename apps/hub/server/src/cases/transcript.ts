import { createHash } from 'node:crypto'
import type { ClaraPlanTodo, ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import type { CaseRecord, CaseRevisionKind } from './store.ts'

const DEFAULT_MAX_CHARS = 24_000
const MESSAGE_MAX_CHARS = 4_000

export type TranscriptThread = {
  thread: ClaraThread
  messages: ClaraThreadMessage[]
  todos?: ClaraPlanTodo[]
}

export type TranscriptInput = {
  kind: CaseRevisionKind
  record: CaseRecord
  request: string
  /** The primary thread first, then each linked subthread. */
  threads: TranscriptThread[]
  /** The earlier intent summary, included in an outcome prompt. */
  intent?: string
  maxChars?: number
}

export type CaseTranscript = {
  text: string
  hash: string
  truncated: boolean
}

/**
 * Build the self-contained prompt body for one revision. The summarizer runs
 * in a fresh harness thread, so it sees only what this function emits: the
 * request, the plan, and the human/assistant text of every linked thread. Tool
 * payloads are deliberately omitted; the plan is the reviewable work record.
 */
export function buildTranscript(input: TranscriptInput): CaseTranscript {
  const lines: string[] = []
  lines.push(`Case: ${input.record.title ?? 'Untitled case'}`)
  lines.push(`Primary request: ${input.request.trim() || '(not recorded yet)'}`)
  lines.push(`Revision kind: ${input.kind}`)
  lines.push(`Case status: ${input.record.status}`)
  if (input.kind === 'outcome' && input.intent?.trim()) {
    lines.push('')
    lines.push('Original intent summary:')
    lines.push(input.intent.trim())
  }
  lines.push('')

  input.threads.forEach((item, index) => {
    const role = index === 0 ? 'PRIMARY THREAD' : 'LINKED SUBTHREAD'
    lines.push(`${role}: ${item.thread.title ?? '(untitled)'}`)
    if (item.todos && item.todos.length > 0) {
      lines.push('Plan:')
      for (const todo of item.todos) lines.push(`- [${todo.status}] ${todo.content}`)
    } else {
      lines.push('Plan: (none)')
    }
    lines.push('')
    for (const message of item.messages) {
      const line = renderMessage(message)
      if (line) lines.push(line)
    }
    lines.push('')
  })

  const full = lines.join('\n').trim()
  const maxChars = Math.max(2_000, input.maxChars ?? DEFAULT_MAX_CHARS)
  const truncated = full.length > maxChars
  const text = truncated ? truncate(full, maxChars) : full
  const hash = createHash('sha256').update(full).digest('hex')
  return { text, hash, truncated }
}

function renderMessage(message: ClaraThreadMessage): string | undefined {
  if (message.type === 'user') {
    const text = cap(message.text)
    return text ? `User: ${text}` : undefined
  }
  if (message.type === 'assistant') {
    const parts = message.content
      .filter((part): part is Extract<typeof part, { type: 'text' }> => part.type === 'text')
      .map((part) => part.text.trim())
      .filter(Boolean)
    const text = cap(parts.join('\n'))
    return text ? `Assistant: ${text}` : undefined
  }
  return undefined
}

function cap(text: string): string {
  const trimmed = text.trim()
  if (trimmed.length <= MESSAGE_MAX_CHARS) return trimmed
  return `${trimmed.slice(0, MESSAGE_MAX_CHARS)}\n[... message truncated ...]`
}

function truncate(text: string, maxChars: number): string {
  const headLength = Math.floor(maxChars * 0.6)
  const tailLength = Math.max(0, maxChars - headLength - 32)
  return `${text.slice(0, headLength)}\n\n[... transcript truncated ...]\n\n${text.slice(
    text.length - tailLength
  )}`
}
