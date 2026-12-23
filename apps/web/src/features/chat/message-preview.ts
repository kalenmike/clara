import type {
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantTool,
  ClaraThreadMessageUser,
} from '@clara/api-contract'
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

/** The first non-empty line, used for a collapsed message preview. */
export function firstLine(text: string): string {
  const line = text.split('\n').find((value) => value.trim().length > 0)
  return line?.trim() ?? ''
}

export function userPreview(message: ClaraThreadMessageUser): string {
  const text = firstLine(message.text)
  if (text) return text
  const files = message.files?.length ?? 0
  if (files > 0) return `${files} attachment${files === 1 ? '' : 's'}`
  return ''
}

/** One kind of activity in a reply and how many times it happened. */
export interface VerbCount {
  verb: string
  count: number
}

/**
 * The collapsed summary of a reply. A reply without text that made several tool
 * calls returns how often it used each verb, since their arguments run together
 * on one line. Everything else is a single line of text.
 */
export function assistantPreview(
  message: ClaraThreadMessageAssistant,
  verbosity: Verbosity,
  directory?: string
): string | readonly VerbCount[] {
  let text = ''
  let reasoning = ''
  const tools: ClaraThreadMessageAssistantTool[] = []
  const verbs = new Map<string, number>()
  const countVerb = (verb: string) => verbs.set(verb, (verbs.get(verb) ?? 0) + 1)
  for (const part of message.content) {
    if (part.type === 'text') {
      if (!text) text = firstLine(part.text)
    } else if (part.type === 'tool') {
      if (!verbosity.activity) continue
      tools.push(part)
      countVerb(part.name)
    } else if (verbosity.activity && part.text.trim()) {
      if (!reasoning) reasoning = firstLine(part.text)
      countVerb(THINKING_VERB)
    }
  }
  if (text) return text
  if (tools.length > 1) return Array.from(verbs, ([verb, count]) => ({ verb, count }))
  if (tools[0]) return toolCallPreview(tools[0], directory)
  if (reasoning) return reasoning
  if (message.error) return firstLine(message.error.message)
  return ''
}

/** One tool call with its path or command argument shortened for the summary. */
export function toolCallPreview(tool: ClaraThreadMessageAssistantTool, directory?: string): string {
  const argument = toolArgument(tool)
  if (!argument) return tool.name
  const text =
    argument.kind === 'path'
      ? relativeToDirectory(directory, argument.text)
      : firstLine(argument.text)
  if (!text) return tool.name
  const clipped =
    argument.kind === 'path' ? clipStart(text, MAX_TOOL_ARGUMENT) : clipEnd(text, MAX_TOOL_ARGUMENT)
  return `${tool.name}(${clipped})`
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
