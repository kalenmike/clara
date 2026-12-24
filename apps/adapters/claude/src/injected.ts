import type { ClaraJsonValue, ClaraMessageOrigin } from '@clara/api-contract'

/** Claude Code's prefix on input a host sent without a typed prompt. */
const NON_USER_PREFIX = /^\[MESSAGE FROM NON-USER SOURCE - NOT USER INPUT\]\r?\n/

const INTERRUPT_MARKER = /^\[Request interrupted by user(?: for tool use)?\]$/

export type InjectedEntry = {
  origin?: unknown
  promptSource?: unknown
}

export type Injected =
  /** A finished background task, reported in Claude Code's XML envelope. */
  | { as: 'background-task' }
  /** Input someone other than the person wrote for the agent to act on. */
  | { as: 'prompt'; origin: ClaraMessageOrigin; text: string }
  /** A harness notice that is not part of the conversation. */
  | { as: 'notice'; origin: ClaraMessageOrigin; text: string }

/**
 * Classify a user-role transcript entry from the provenance Claude Code records
 * on it. Returns undefined for the person's own prompts, which either say
 * `human` or, like every prompt Clara sends, carry no origin at all. Text is
 * never used to guess, so notification XML the person pastes stays theirs.
 */
export function classifyInjected(entry: InjectedEntry, text: string): Injected | undefined {
  const origin = recordOf(entry.origin)
  const kind = textOf(origin?.kind)
  if (!origin || !kind) {
    // The interrupt marker has no origin. A typed prompt records its source,
    // so the marker's exact text without one can only be Claude Code's own.
    return entry.promptSource === undefined && INTERRUPT_MARKER.test(text.trim())
      ? { as: 'notice', origin: { kind: 'harness' }, text: text.trim() }
      : undefined
  }

  switch (kind) {
    case 'human':
      return undefined
    case 'task-notification':
      switch (origin.subkind) {
        case undefined:
          return { as: 'background-task' }
        case 'scheduled-trigger':
          return { as: 'prompt', origin: { kind: 'automation' }, text }
        case 'peer-send-message':
          return { as: 'prompt', origin: { kind: 'agent' }, text }
        default:
          return { as: 'notice', origin: { kind: 'harness' }, text }
      }
    case 'peer':
    case 'coordinator':
    case 'observer': {
      const label = textOf(origin.name)
      return {
        as: 'prompt',
        origin: { kind: 'agent', ...(label ? { label } : {}) },
        text: textOf(origin.body) ?? text,
      }
    }
    default: {
      const label = kind === 'channel' ? textOf(origin.server) : undefined
      return {
        as: 'notice',
        origin: { kind: 'harness', ...(label ? { label } : {}) },
        text: stripNonUserPrefix(text),
      }
    }
  }
}

export function stripNonUserPrefix(text: string): string {
  return text.replace(NON_USER_PREFIX, '')
}

/**
 * Turn the notification envelope into readable text plus the fields clients
 * render, so no client has to parse Claude Code's XML.
 */
export function readTaskNotification(
  raw: string,
  commandFor: (toolUseID: string) => string | undefined
): {
  text: string
  description?: string
  metadata: { backgroundTask: Record<string, ClaraJsonValue> }
} {
  // A result is free text that can hold tags of its own, so take it out first.
  const result = /<result>([\s\S]*)<\/result>/.exec(raw)
  const envelope = result ? raw.replace(result[0], () => '') : raw
  const field = (name: string) =>
    textOf(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(envelope)?.[1])

  const status = statusOf(field('status'))
  const toolUseID = field('tool-use-id')
  const fields = {
    status,
    taskID: field('task-id'),
    toolUseID,
    outputFile: field('output-file'),
    command: toolUseID ? commandFor(toolUseID) : undefined,
    note: field('note'),
    result: textOf(result?.[1]),
  }
  const backgroundTask: Record<string, ClaraJsonValue> = {}
  for (const [name, value] of Object.entries(fields)) {
    if (value) backgroundTask[name] = value
  }

  const summary = field('summary') ?? (status ? `Background task ${status}` : undefined)
  if (!summary) return { text: raw.trim(), metadata: { backgroundTask } }
  return {
    text: [
      summary,
      status ? `Status: ${status}` : undefined,
      fields.outputFile ? `Output: ${fields.outputFile}` : undefined,
      fields.note,
      fields.result,
    ]
      .filter(Boolean)
      .join('\n'),
    description: summary,
    metadata: { backgroundTask },
  }
}

function statusOf(value: string | undefined): 'completed' | 'failed' | 'stopped' | undefined {
  if (value === 'killed') return 'stopped'
  return value === 'completed' || value === 'failed' || value === 'stopped' ? value : undefined
}

function textOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}
