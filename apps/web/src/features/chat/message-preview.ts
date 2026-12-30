import type {
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantTool,
  ClaraThreadMessageUser,
} from '@clara/api-contract'
import { readCommand } from '@clara/shared-types'
import { guardianDecision, isCodexGuardian } from '@/features/chat/codex-guardian'
import type { Verbosity } from '@/features/chat/verbosity'
import { normalizePath } from '@/lib/path'

/** The longest tool argument shown in a collapsed assistant summary. */
const MAX_TOOL_ARGUMENT = 60

/** Names reasoning, both on its own disclosure and in a list of verbs. */
export const THINKING_VERB = 'Thinking'

const TOOL_ARGUMENTS: readonly { key: string; kind: 'command' | 'path' | 'text' }[] = [
  { key: 'command', kind: 'command' },
  { key: 'filePath', kind: 'path' },
  { key: 'file_path', kind: 'path' },
  { key: 'path', kind: 'path' },
  { key: 'directory', kind: 'path' },
  { key: 'dir', kind: 'path' },
  { key: 'workdir', kind: 'path' },
  { key: 'cwd', kind: 'path' },
  { key: 'pattern', kind: 'text' },
  { key: 'query', kind: 'text' },
  { key: 'url', kind: 'text' },
  { key: 'description', kind: 'text' },
  { key: 'name', kind: 'text' },
]

/** One kind of activity in a reply and how many times it happened. */
export interface VerbCount {
  verb: string
  count: number
}

/**
 * The summary of a collapsed message. Prose is Markdown; a command is its name and arguments; an
 * error or count is literal text; one tool call is its name and argument; several tool calls are verb counts.
 * Prose that came with tool calls carries their counts too.
 */
export type MessagePreview =
  | { kind: 'markdown'; text: string; omitted: boolean; verbs?: readonly VerbCount[] }
  | { kind: 'text'; text: string; omitted: boolean }
  | { kind: 'command'; name: string; text: string; omitted: boolean }
  | { kind: 'call'; name: string; detail: string }
  | { kind: 'verbs'; verbs: readonly VerbCount[] }

/** The first visible line of a message and whether later text was left out. */
export interface LinePreview {
  text: string
  omitted: boolean
}

/** A code fence or a horizontal rule, which has no text of its own to show. */
const MARKER_LINE = /^\s*(?:`{3,}[^`]*|~{3,}.*|([-*_])[ \t]*(?:\1[ \t]*){2,}|=+)$/

function summarizeLines(lines: readonly string[]): LinePreview {
  const visible = lines.map((line) => line.trim()).filter(Boolean)
  return { text: visible[0] ?? '', omitted: visible.length > 1 }
}

/** The first non-empty line, used for a collapsed message preview. */
export function firstLinePreview(text: string): LinePreview {
  return summarizeLines(text.split('\n'))
}

function firstLine(text: string): string {
  return firstLinePreview(text).text
}

function firstProseLine(text: string): LinePreview {
  return summarizeLines(text.split('\n').filter((line) => !MARKER_LINE.test(line)))
}

export function endsWithEllipsis(text: string): boolean {
  return /(?:…|\.\.\.)\s*$/.test(text)
}

export function userPreview(message: ClaraThreadMessageUser): MessagePreview {
  const command = readCommand(message)
  if (command) {
    return { kind: 'command', name: command.name, ...firstProseLine(command.arguments ?? '') }
  }
  const prose = firstProseLine(message.text)
  if (prose.text) return { kind: 'markdown', text: prose.text, omitted: prose.omitted }
  const files = message.files?.length ?? 0
  return {
    kind: 'text',
    text: files > 0 ? `${files} attachment${files === 1 ? '' : 's'}` : '',
    omitted: false,
  }
}

/**
 * The collapsed summary of a reply. A reply without text that made several tool
 * calls returns how often it used each verb, since their arguments run together
 * on one line. A reply with text keeps its first line and adds those counts, so
 * its calls are not hidden. Everything else is a single line of text.
 */
export function assistantPreview(
  message: ClaraThreadMessageAssistant,
  verbosity: Verbosity,
  directory?: string
): MessagePreview {
  let text = ''
  let textOmitted = false
  let reasoning = ''
  let reasoningOmitted = false
  const guardian = isCodexGuardian(message)
  const tools: ClaraThreadMessageAssistantTool[] = []
  const verbs = new Map<string, number>()
  const countVerb = (verb: string) => verbs.set(verb, (verbs.get(verb) ?? 0) + 1)
  for (const part of message.content) {
    if (part.type === 'text') {
      const decision = guardian ? guardianDecision(part.text) : undefined
      const line = firstProseLine(decision?.rationale ?? part.text)
      if (line.text) {
        if (text) textOmitted = true
        else {
          text = line.text
          textOmitted = line.omitted
        }
      }
    } else if (part.type === 'tool') {
      if (!verbosity.activity) continue
      tools.push(part)
      countVerb(part.name)
    } else if (verbosity.activity && part.text.trim()) {
      const line = firstProseLine(part.text)
      if (line.text) {
        if (reasoning) reasoningOmitted = true
        else {
          reasoning = line.text
          reasoningOmitted = line.omitted
        }
      }
      countVerb(THINKING_VERB)
    }
  }
  const counts = Array.from(verbs, ([verb, count]) => ({ verb, count }))
  if (text) {
    return {
      kind: 'markdown',
      text,
      omitted: textOmitted,
      ...(tools.length > 0 ? { verbs: counts } : {}),
    }
  }
  if (tools.length > 1) return { kind: 'verbs', verbs: counts }
  if (tools[0]) {
    return { kind: 'call', name: tools[0].name, detail: toolCallDetail(tools[0], directory) }
  }
  if (reasoning) return { kind: 'markdown', text: reasoning, omitted: reasoningOmitted }
  const error = message.error ? firstLinePreview(message.error.message) : undefined
  return { kind: 'text', text: error?.text ?? '', omitted: error?.omitted ?? false }
}

/** The argument that best names a call: its command, path, query, or first text. */
export function toolArgumentText(
  tool: ClaraThreadMessageAssistantTool,
  directory?: string
): string | undefined {
  const argument = toolArgument(tool)
  if (!argument) return undefined
  if (argument.kind !== 'path') return firstLine(argument.text)
  const path = relativeToDirectory(directory, argument.text)
  // A search of the whole thread directory is better named by its pattern.
  const pattern = tool.state.status === 'streaming' ? undefined : tool.state.input.pattern
  return path === '.' && typeof pattern === 'string' && pattern.trim() ? firstLine(pattern) : path
}

/** The path or command argument of one tool call, shortened for the summary. */
export function toolCallDetail(tool: ClaraThreadMessageAssistantTool, directory?: string): string {
  const argument = toolArgument(tool)
  const text = toolArgumentText(tool, directory)
  if (!argument || !text) return ''
  return argument.kind === 'path'
    ? clipStart(text, MAX_TOOL_ARGUMENT)
    : clipEnd(text, MAX_TOOL_ARGUMENT)
}

function toolArgument(
  tool: ClaraThreadMessageAssistantTool
): { kind: 'command' | 'path' | 'text'; text: string } | undefined {
  if (tool.state.status === 'streaming') return undefined
  const input = tool.state.input
  for (const { key, kind } of TOOL_ARGUMENTS) {
    const value = input[key]
    if (typeof value === 'string' && value.trim().length > 0) {
      return { kind, text: value.trim() }
    }
  }
  for (const value of Object.values(input)) {
    if (typeof value === 'string' && value.trim().length > 0) {
      return { kind: 'text', text: value.trim() }
    }
  }
  return undefined
}

function relativeToDirectory(directory: string | undefined, value: string): string {
  const path = firstLine(value).replace(/\\/g, '/')
  if (!directory) return path
  const root = normalizePath(directory)
  if (!root) return path
  if (path === root) return '.'
  if (path.startsWith(`${root}/`)) return path.slice(root.length + 1)
  return path
}

function clipStart(text: string, max: number): string {
  if (text.length <= max) return text
  return `…${text.slice(text.length - (max - 1))}`
}

function clipEnd(text: string, max: number): string {
  if (text.length <= max) return text
  return `${text.slice(0, max - 1)}…`
}
