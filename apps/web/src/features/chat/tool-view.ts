import type {
  ClaraJsonValue,
  ClaraThreadMessageAssistantTool,
  ClaraToolContent,
} from '@clara/api-contract'
import { parsePlanTodos, type PlanTodo } from '@/features/chat/thread-plan'
import {
  diffFromContent,
  diffFromEdits,
  diffFromPatches,
  type ToolDiff,
} from '@/features/chat/tool-diff'
import { normalizeToolName } from '@/features/chat/tool-tone'

type ToolInput = Record<string, ClaraJsonValue>
type FinishedState = Extract<
  ClaraThreadMessageAssistantTool['state'],
  { status: 'completed' | 'error' }
>

/** One short argument shown above the body. */
export type ToolDetail = { label?: string; value: string }

export type ToolBody =
  | { kind: 'raw'; text: string }
  | { kind: 'code'; text: string; language: 'bash' | 'javascript' }
  | { kind: 'prompt'; text: string }
  | { kind: 'diff'; diff: ToolDiff; filename: string }
  | { kind: 'todos'; todos: PlanTodo[] }

export type FileOutput = {
  kind: 'file'
  text: string
  filename: string
  firstLine: number
  /** The harness's remark about the read, such as a truncation notice. */
  note?: string
}

export type ToolOutput =
  { kind: 'text'; text: string } | FileOutput | { kind: 'link'; text: string; uri: string }

export type ToolView = {
  details: ToolDetail[]
  body?: ToolBody
  /** One entry per content item. `null` marks a result with nothing to add. */
  outputs: (ToolOutput | null)[]
}

type KnownInput = {
  details: ToolDetail[]
  body?: ToolBody
  /** Input fields the details and body already show. */
  used: readonly string[]
  output?: (text: string, state: FinishedState) => ToolOutput | null
}

type InputReader = (input: ToolInput, tool: ClaraThreadMessageAssistantTool) => KnownInput | null

const PATH_KEYS = ['path', 'file_path', 'filePath']
const BEFORE_KEYS = ['oldString', 'old_string', 'oldText']
const AFTER_KEYS = ['newString', 'new_string', 'newText']

const READERS: Record<string, InputReader> = {
  bash: readCommand,
  shell: readCommand,
  terminal: readCommand,
  read: readFile,
  edit: readEdit,
  multiedit: readEdit,
  write: readWrite,
  grep: readSearch,
  glob: readSearch,
  find: readSearch,
  todowrite: readTodos,
  execute: readScript,
  subagent: readDelegation,
  task: readDelegation,
  agent: readDelegation,
  webfetch: (input) => readLine(input, ['url']),
  websearch: (input) => readLine(input, ['query']),
  toolsearch: (input) => readLine(input, ['query']),
  skill: (input) => readLine(input, ['id', 'skill', 'name']),
}

const cache = new WeakMap<object, { name: string; view: ToolView }>()

/**
 * What to show for a call. Tools and input shapes Clara recognizes get a
 * readable view; everything else keeps its input as JSON. Find indexes the same
 * view, so the text here must be exactly the text on screen.
 */
export function toolView(tool: ClaraThreadMessageAssistantTool): ToolView {
  const { state } = tool
  // Only settled states are cached: a running one can still change in place.
  const settled = state.status === 'completed' || state.status === 'error'
  const cached = settled ? cache.get(state) : undefined
  if (cached?.name === tool.name) return cached.view
  const view = buildView(tool)
  if (settled) cache.set(state, { name: tool.name, view })
  return view
}

function buildView(tool: ClaraThreadMessageAssistantTool): ToolView {
  const { state } = tool
  if (state.status === 'streaming') return { ...rawInput(state.input), outputs: [] }

  const name = normalizeToolName(tool.name)
  const reader = Object.hasOwn(READERS, name) ? READERS[name] : undefined
  const known = reader?.(state.input, tool) ?? null
  const input = known
    ? {
        details: [...known.details, ...leftovers(state.input, known.used)],
        ...(known.body ? { body: known.body } : {}),
      }
    : rawInput(JSON.stringify(state.input, null, 2))

  const outputs =
    state.status === 'completed'
      ? state.content.map((item) => outputOf(item, state, known?.output))
      : []
  return { ...input, outputs }
}

function rawInput(text: string): Pick<ToolView, 'details' | 'body'> {
  return { details: [], ...(text && text !== '{}' ? { body: { kind: 'raw', text } } : {}) }
}

function outputOf(
  item: ClaraToolContent,
  state: FinishedState,
  read: KnownInput['output']
): ToolOutput | null {
  if (item.type !== 'text') return { kind: 'link', text: item.name ?? item.uri, uri: item.uri }
  const output: ToolOutput | null = read
    ? read(item.text, state)
    : { kind: 'text', text: item.text }
  return output?.kind === 'text' && !output.text.trim() ? null : output
}

/** Arguments a view has no place for still show, so nothing is hidden. */
function leftovers(input: ToolInput, used: readonly string[]): ToolDetail[] {
  return Object.entries(input)
    .filter(([key, value]) => !used.includes(key) && value !== null && value !== undefined)
    .map(([key, value]) => ({
      label: key,
      value: typeof value === 'string' ? value : JSON.stringify(value),
    }))
}

/** The first of several spellings of one argument that holds a string. */
function pick(input: ToolInput, keys: readonly string[]): { key: string; value: string } | null {
  for (const key of keys) {
    const value = input[key]
    if (typeof value === 'string') return { key, value }
  }
  return null
}

function pickFilled(input: ToolInput, keys: readonly string[]) {
  const found = pick(input, keys)
  return found && found.value.trim() ? found : null
}

function readCommand(input: ToolInput, tool: ClaraThreadMessageAssistantTool): KnownInput | null {
  const command = pickFilled(input, ['command'])
  if (!command) return null
  const description = pickFilled(input, ['description'])
  const exit = tool.state.status === 'streaming' ? undefined : tool.state.metadata?.exit
  return {
    details: [
      ...(description ? [{ value: description.value }] : []),
      ...(typeof exit === 'number' && exit !== 0 ? [{ label: 'exit', value: String(exit) }] : []),
    ],
    body: { kind: 'code', text: command.value, language: 'bash' },
    used: ['command', ...(description ? ['description'] : [])],
    output: (text) => ({ kind: 'text', text: stripAnsi(text) }),
  }
}

function readScript(input: ToolInput): KnownInput | null {
  const code = pickFilled(input, ['code'])
  if (!code) return null
  return {
    details: [],
    body: { kind: 'code', text: code.value, language: 'javascript' },
    used: ['code'],
  }
}

function readFile(input: ToolInput): KnownInput | null {
  const path = pickFilled(input, PATH_KEYS)
  if (!path) return null
  const offset = positiveInteger(input.offset)
  const limit = positiveInteger(input.limit)
  const start = offset ?? 1
  const range =
    limit !== undefined
      ? `${start}–${start + limit - 1}`
      : offset !== undefined
        ? `from ${offset}`
        : undefined
  return {
    details: [{ value: path.value }, ...(range ? [{ label: 'lines', value: range }] : [])],
    used: [
      path.key,
      ...(offset !== undefined ? ['offset'] : []),
      ...(limit !== undefined ? ['limit'] : []),
    ],
    output: (text, state) => fileOutput(text, path, start, state),
  }
}

function readEdit(input: ToolInput, tool: ClaraThreadMessageAssistantTool): KnownInput | null {
  const path = pickFilled(input, PATH_KEYS)
  if (!path) return null

  const used = [path.key]
  const edits: { before: string; after: string }[] = []
  if (Array.isArray(input.edits)) {
    for (const item of input.edits) {
      const edit = isRecord(item) ? readReplacement(item) : null
      if (!edit) return null
      edits.push(edit)
    }
    used.push('edits')
  } else {
    const edit = readReplacement(input)
    if (!edit) return null
    edits.push(edit)
    used.push(...edit.keys)
  }
  if (edits.length === 0) return null

  const patches = filePatches(tool)
  const diff = (patches && diffFromPatches(patches)) ?? diffFromEdits(edits)
  return {
    details: [{ value: path.value }],
    body: { kind: 'diff', diff, filename: path.value },
    used,
    output: withoutConfirmation,
  }
}

function readReplacement(input: ToolInput) {
  const before = pick(input, BEFORE_KEYS)
  const after = pick(input, AFTER_KEYS)
  if (!before || !after) return null
  return { before: before.value, after: after.value, keys: [before.key, after.key] }
}

/** Patches a harness attached to a finished edit, or undefined when any is missing. */
function filePatches(tool: ClaraThreadMessageAssistantTool): string[] | undefined {
  if (tool.state.status !== 'completed') return undefined
  const files = tool.state.metadata?.files
  if (!Array.isArray(files) || files.length === 0) return undefined
  const patches = files.map((file) => (isRecord(file) ? file.patch : undefined))
  return patches.every((patch): patch is string => typeof patch === 'string') ? patches : undefined
}

function readWrite(input: ToolInput): KnownInput | null {
  const path = pickFilled(input, PATH_KEYS)
  const content = pick(input, ['content'])
  if (!path || !content) return null
  return {
    details: [{ value: path.value }],
    body: { kind: 'diff', diff: diffFromContent(content.value), filename: path.value },
    used: [path.key, 'content'],
    output: withoutConfirmation,
  }
}

function readSearch(input: ToolInput): KnownInput | null {
  const pattern = pickFilled(input, ['pattern'])
  if (!pattern) return null
  const path = pickFilled(input, PATH_KEYS)
  return {
    details: [{ value: pattern.value }, ...(path ? [{ label: 'in', value: path.value }] : [])],
    used: ['pattern', ...(path ? [path.key] : [])],
  }
}

function readTodos(input: ToolInput): KnownInput | null {
  const todos = parsePlanTodos(input.todos)
  // A partly understood list would drop entries, so show the JSON instead.
  if (!todos || !Array.isArray(input.todos) || todos.length !== input.todos.length) return null
  return {
    details: todos.length === 0 ? [{ value: 'Cleared the list' }] : [],
    ...(todos.length > 0 ? { body: { kind: 'todos', todos } } : {}),
    used: ['todos'],
    output: () => null,
  }
}

function readDelegation(input: ToolInput): KnownInput | null {
  const prompt = pickFilled(input, ['prompt'])
  if (!prompt) return null
  const agent = pickFilled(input, ['agent', 'subagent_type'])
  const description = pickFilled(input, ['description'])
  const shown = [agent, description].filter((item) => item !== null)
  return {
    details: shown.map(({ value }) => ({ value })),
    body: { kind: 'prompt', text: prompt.value },
    used: ['prompt', ...shown.map(({ key }) => key)],
  }
}

function readLine(input: ToolInput, keys: readonly string[]): KnownInput | null {
  const main = pickFilled(input, keys)
  return main ? { details: [{ value: main.value }], used: [main.key] } : null
}

/** "Edited file.ts" repeats the diff above it. Longer results carry news. */
function withoutConfirmation(text: string): ToolOutput | null {
  return text.trim().includes('\n') ? { kind: 'text', text } : null
}

/** The remark says when the requested offset was past the end of the file. */
const OPENCODE_HEADER = /^Read file [^\n]*, lines \d+-\d+(?: \(([^\n]*)\))?\n/
const PI_NOTICE = /\n\n(\[[^\n]*\boffset=\d+[^\n]*\])\s*$/

/**
 * Move a harness's line numbers out of the text so they can sit in a gutter.
 * Each harness frames file text its own way, and anything unfamiliar, such as a
 * directory or an image notice, stays plain text.
 */
function fileOutput(
  text: string,
  path: { key: string; value: string },
  start: number,
  state: FinishedState
): ToolOutput {
  const plain: ToolOutput = { kind: 'text', text }
  const filename = path.value

  const header = OPENCODE_HEADER.exec(text)
  if (header) {
    const file = numberedFile(text.slice(header[0].length), /^(\d+):(?: |$)/, filename)
    if (!file) return plain
    const note = [header[1], file.note].filter(Boolean).join('\n')
    return { ...file, ...(note ? { note } : {}) }
  }
  if (path.key === 'file_path') return numberedFile(text, /^ *(\d+)[\t→]/, filename) ?? plain

  // Pi returns the file as it is. OpenCode results always carry `truncated`.
  if (state.metadata && 'truncated' in state.metadata) return plain
  if (state.content?.some((item) => item.type !== 'text')) return plain
  const notice = PI_NOTICE.exec(text)
  const body = notice ? text.slice(0, notice.index) : text
  if (!body) return plain
  return {
    kind: 'file',
    text: body,
    filename,
    firstLine: start,
    ...(notice ? { note: notice[1] } : {}),
  }
}

/** Unnumbered lines are only accepted after the last numbered one, as a note. */
function numberedFile(text: string, prefix: RegExp, filename: string): FileOutput | null {
  const lines = text.split('\n')
  const body: string[] = []
  let firstLine = 0
  for (const line of lines) {
    const match = prefix.exec(line)
    if (!match) break
    const number = Number(match[1])
    if (body.length === 0) firstLine = number
    else if (number !== firstLine + body.length) break
    body.push(line.slice(match[0].length))
  }
  if (body.length === 0) return null

  const rest = lines.slice(body.length)
  if (rest.some((line) => prefix.test(line))) return null
  const note = rest.join('\n').trim()
  return { kind: 'file', text: body.join('\n'), filename, firstLine, ...(note ? { note } : {}) }
}

// eslint-disable-next-line no-control-regex -- terminal output carries escape codes
const ANSI = /\u001b(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\)|[@-Z\\-_])/g

/** Terminal colors and cursor moves, which are noise outside a terminal. */
export function stripAnsi(text: string): string {
  return text.includes('\u001b') ? text.replace(ANSI, '') : text
}

function positiveInteger(value: ClaraJsonValue | undefined): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined
}

function isRecord(value: ClaraJsonValue | undefined): value is ToolInput {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
