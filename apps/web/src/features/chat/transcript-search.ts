import type {
  ClaraModelRef,
  ClaraThreadMessageAssistantTool,
  ClaraThreadMessageShell,
} from '@clara/api-contract'
import { readCommand } from '@clara/shared-types'
import { guardianDecision, guardianRequest, isCodexGuardian } from '@/features/chat/codex-guardian'
import type { FindHighlightRange, FindRangeLookup } from '@/features/chat/markdown-find'
import { markdownBlockSegmentID, projectMarkdown } from '@/features/chat/markdown-find'
import { findLiteralMatches } from '@/features/find/literal-search'
import { isQuestionTool } from '@/features/chat/questions'
import type { TimelineItem } from '@/features/chat/timeline'
import { stripAnsi, toolView } from '@/features/chat/tool-view'
import type { Verbosity } from '@/features/chat/verbosity'

type TranscriptReveal = {
  messageID: string
  kind: 'message' | 'reasoning' | 'tool'
  /** Assistant content array index, when the segment belongs to a part. */
  contentIndex?: number
  toolID?: string
}

type TranscriptSegmentKind = 'markdown' | 'plain' | 'tool' | 'markdown-block'

export type TranscriptSegment = {
  id: string
  rowKey: string
  rowIndex: number
  messageID?: string
  kind: TranscriptSegmentKind
  text: string
  reveal?: TranscriptReveal
}

export type TranscriptMatch = {
  id: string
  segmentID: string
  rowKey: string
  rowIndex: number
  messageID?: string
  start: number
  end: number
  reveal?: TranscriptReveal
}

export type TranscriptSegmentOptions = {
  verbosity: Verbosity
  modelName?: (ref: ClaraModelRef) => string
}

export type TranscriptMatchRange = FindHighlightRange

/** Segment id builders shared with the transcript renderer. */
export const transcriptSegmentIDs = {
  userText: (messageID: string) => `${messageID}:text`,
  userCommand: (messageID: string) => `${messageID}:user-command`,
  assistantText: (messageID: string, contentIndex: number) => `${messageID}:text:${contentIndex}`,
  assistantReasoning: (messageID: string, contentIndex: number) =>
    `${messageID}:reasoning:${contentIndex}`,
  assistantError: (messageID: string) => `${messageID}:error`,
  assistantErrorHint: (messageID: string) => `${messageID}:error-hint`,
  toolInput: (messageID: string, toolID: string) => `${messageID}:tool:${toolID}:input`,
  toolDetail: (messageID: string, toolID: string, index: number) =>
    `${messageID}:tool:${toolID}:detail:${index}`,
  toolTodo: (messageID: string, toolID: string, index: number) =>
    `${messageID}:tool:${toolID}:todo:${index}`,
  toolContent: (messageID: string, toolID: string, contentIndex: number) =>
    `${messageID}:tool:${toolID}:content:${contentIndex}`,
  /** The harness's remark under a file it read, such as a truncation notice. */
  toolContentNote: (messageID: string, toolID: string, contentIndex: number) =>
    `${messageID}:tool:${toolID}:content:${contentIndex}:note`,
  toolError: (messageID: string, toolID: string) => `${messageID}:tool:${toolID}:error`,
  shellCommand: (messageID: string) => `${messageID}:command`,
  shellOutput: (messageID: string) => `${messageID}:output`,
} as const

type RowContext = {
  rowKey: string
  rowIndex: number
  messageID: string
}

type MarkdownOptions = RowContext & {
  base: string
  reveal: TranscriptReveal
  breaks?: boolean
}

function markdownSegments(markdown: string, options: MarkdownOptions): TranscriptSegment[] {
  return projectMarkdown(markdown, { breaks: options.breaks })
    .blocks.filter((block) => block.text.length > 0)
    .map((block) => ({
      id: markdownBlockSegmentID(options.base, block.index),
      rowKey: options.rowKey,
      rowIndex: options.rowIndex,
      messageID: options.messageID,
      kind: 'markdown-block',
      text: block.text,
      reveal: { ...options.reveal },
    }))
}

function plainSegment(
  context: RowContext,
  id: string,
  text: string,
  reveal: TranscriptReveal,
  kind: TranscriptSegmentKind = 'plain'
): TranscriptSegment | null {
  if (text.length === 0) return null
  return {
    id,
    rowKey: context.rowKey,
    rowIndex: context.rowIndex,
    messageID: context.messageID,
    kind,
    text,
    reveal: { ...reveal },
  }
}

function guardianFields(
  context: RowContext,
  fields: { value: string }[],
  prefix: string
): TranscriptSegment[] {
  return fields.flatMap(({ value }, index) => {
    const segment = plainSegment(context, `${prefix}:${index}`, value, {
      messageID: context.messageID,
      kind: 'message',
    })
    return segment ? [segment] : []
  })
}

function assistantErrorHint(type: string): string | null {
  if (type === 'provider.auth') {
    return 'Check this provider’s credentials, or switch to another model.'
  }
  if (type === 'provider.quota') {
    return 'This provider account has no available credit. Top up the account or switch models.'
  }
  return null
}

function toolSegments(
  context: RowContext,
  tool: ClaraThreadMessageAssistantTool,
  contentIndex: number
): TranscriptSegment[] {
  const segments: TranscriptSegment[] = []
  const reveal: TranscriptReveal = {
    messageID: context.messageID,
    kind: 'tool',
    contentIndex,
    toolID: tool.id,
  }
  const add = (id: string, text: string) => {
    const segment = plainSegment(context, id, text, reveal, 'tool')
    if (segment) segments.push(segment)
  }

  const { details, body, outputs } = toolView(tool)
  details.forEach((detail, index) => {
    add(transcriptSegmentIDs.toolDetail(context.messageID, tool.id, index), detail.value)
  })
  if (body?.kind === 'todos') {
    body.todos.forEach((todo, index) => {
      add(transcriptSegmentIDs.toolTodo(context.messageID, tool.id, index), todo.content)
    })
  } else if (body) {
    const text = body.kind === 'diff' ? body.diff.text : body.text
    add(transcriptSegmentIDs.toolInput(context.messageID, tool.id), text)
  }
  outputs.forEach((output, index) => {
    if (!output) return
    add(transcriptSegmentIDs.toolContent(context.messageID, tool.id, index), output.text)
    if (output.kind === 'file' && output.note) {
      add(transcriptSegmentIDs.toolContentNote(context.messageID, tool.id, index), output.note)
    }
  })

  const state = tool.state
  if (state.status === 'error') {
    add(transcriptSegmentIDs.toolError(context.messageID, tool.id), state.error.message)
  }
  return segments
}

function assistantSegments(
  context: RowContext,
  message: Extract<TimelineItem, { type: 'message' }>['message'],
  verbosity: Verbosity
): TranscriptSegment[] {
  if (message.type !== 'assistant') return []
  const segments: TranscriptSegment[] = []

  if (message.error) {
    const errorReveal: TranscriptReveal = { messageID: message.id, kind: 'message' }
    const error = plainSegment(
      context,
      transcriptSegmentIDs.assistantError(message.id),
      message.error.message,
      errorReveal
    )
    if (error) segments.push(error)
    const hintText = assistantErrorHint(message.error.type)
    if (hintText) {
      const hint = plainSegment(
        context,
        transcriptSegmentIDs.assistantErrorHint(message.id),
        hintText,
        errorReveal
      )
      if (hint) segments.push(hint)
    }
  }

  message.content.forEach((part, contentIndex) => {
    if (part.type === 'text') {
      if (!part.text.trim()) return
      const base = transcriptSegmentIDs.assistantText(message.id, contentIndex)
      const decision = isCodexGuardian(message) ? guardianDecision(part.text) : undefined
      if (decision) {
        const rationale = plainSegment(context, base, decision.rationale, {
          messageID: message.id,
          kind: 'message',
        })
        if (rationale) segments.push(rationale)
        segments.push(...guardianFields(context, decision.fields, `${base}:field`))
        return
      }
      segments.push(
        ...markdownSegments(part.text, {
          ...context,
          base,
          reveal: { messageID: message.id, kind: 'message', contentIndex },
        })
      )
      return
    }

    if (part.type === 'reasoning') {
      if (!verbosity.activity || !part.text.trim()) return
      segments.push(
        ...markdownSegments(part.text, {
          ...context,
          base: transcriptSegmentIDs.assistantReasoning(message.id, contentIndex),
          reveal: { messageID: message.id, kind: 'reasoning', contentIndex },
        })
      )
      return
    }

    if (part.type === 'tool') {
      if (!verbosity.activity || isQuestionTool(part)) return
      segments.push(...toolSegments(context, part, contentIndex))
    }
  })

  return segments
}

function shellSegments(
  context: RowContext,
  message: ClaraThreadMessageShell,
  verbosity: Verbosity
): TranscriptSegment[] {
  if (!verbosity.activity) return []
  const reveal: TranscriptReveal = { messageID: message.id, kind: 'message' }
  const segments: TranscriptSegment[] = []
  const command = plainSegment(
    context,
    transcriptSegmentIDs.shellCommand(message.id),
    message.command,
    reveal
  )
  if (command) segments.push(command)
  const output = message.output?.output
  if (output) {
    const segment = plainSegment(
      context,
      transcriptSegmentIDs.shellOutput(message.id),
      stripAnsi(output),
      reveal
    )
    if (segment) segments.push(segment)
  }
  return segments
}

/**
 * Build searchable segments for conversation bodies that are currently shown.
 * Only message rows count; events, thinking placeholders, system notices, and
 * message chrome (model, tool names, timestamps, file badges) are excluded.
 */
export function buildTranscriptSegments(
  items: readonly TimelineItem[],
  options: TranscriptSegmentOptions
): TranscriptSegment[] {
  const segments: TranscriptSegment[] = []

  items.forEach((item, rowIndex) => {
    if (item.type !== 'message') return
    const { message } = item
    const context: RowContext = {
      rowKey: item.key,
      rowIndex,
      messageID: message.id,
    }

    if (message.type === 'user') {
      const base = transcriptSegmentIDs.userText(message.id)
      if (isCodexGuardian(message)) {
        const request = guardianRequest(message.text)
        segments.push(
          ...guardianFields(context, request.fields, `${base}:field`),
          ...guardianFields(context, request.context, `${base}:context`)
        )
        return
      }
      const command = readCommand(message)
      if (command) {
        const name = plainSegment(
          context,
          transcriptSegmentIDs.userCommand(message.id),
          `/${command.name}`,
          { messageID: message.id, kind: 'message' }
        )
        if (name) segments.push(name)
      }
      segments.push(
        ...markdownSegments(command ? (command.arguments ?? '') : message.text, {
          ...context,
          base,
          reveal: { messageID: message.id, kind: 'message' },
          breaks: true,
        })
      )
      return
    }

    if (message.type === 'assistant') {
      segments.push(...assistantSegments(context, message, options.verbosity))
      return
    }

    if (message.type === 'shell') {
      segments.push(...shellSegments(context, message, options.verbosity))
    }
  })

  return segments
}

/** Stable id for a match within one segment. */
export function transcriptMatchID(segmentID: string, start: number, end: number): string {
  return `${segmentID}:${start}-${end}`
}

/**
 * Find case-insensitive literal matches in segment order, then offset order.
 * Matches never overlap and the input segments are left untouched.
 */
export function findTranscriptMatches(
  segments: readonly TranscriptSegment[],
  query: string
): TranscriptMatch[] {
  if (query.length === 0) return []
  const matches: TranscriptMatch[] = []

  for (const segment of segments) {
    for (const found of findLiteralMatches(segment.text, query)) {
      matches.push({
        id: transcriptMatchID(segment.id, found.start, found.end),
        segmentID: segment.id,
        rowKey: segment.rowKey,
        rowIndex: segment.rowIndex,
        ...(segment.messageID !== undefined ? { messageID: segment.messageID } : {}),
        start: found.start,
        end: found.end,
        ...(segment.reveal ? { reveal: { ...segment.reveal } } : {}),
      })
    }
  }

  return matches
}

/** Group matches into per-segment ranges for highlight plugins and components. */
export function buildMatchRangeMap(
  matches: readonly TranscriptMatch[],
  currentMatchID?: string | null
): Map<string, TranscriptMatchRange[]> {
  const ranges = new Map<string, TranscriptMatchRange[]>()
  for (const match of matches) {
    const range: TranscriptMatchRange = {
      id: match.id,
      start: match.start,
      end: match.end,
      ...(currentMatchID ? { current: match.id === currentMatchID } : {}),
    }
    const existing = ranges.get(match.segmentID)
    if (existing) existing.push(range)
    else ranges.set(match.segmentID, [range])
  }
  return ranges
}

/** Adapt a range map to the lookup shape markdown highlighting expects. */
export function rangeLookupFor(
  ranges: ReadonlyMap<string, readonly FindHighlightRange[]>
): FindRangeLookup {
  return (segmentID) => ranges.get(segmentID)
}
