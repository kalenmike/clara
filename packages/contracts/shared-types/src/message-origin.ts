export type MessageOriginKind = 'user' | 'agent' | 'harness' | 'automation'

export type MessageOrigin = {
  kind: MessageOriginKind
  /** Sender or source name, such as a peer agent or an extension. */
  label?: string
}

type OriginMessage = {
  type: string
  origin?: MessageOrigin
  metadata?: Record<string, unknown>
}

/**
 * Resolve who sent a message. Adapters set `origin` when the harness stores
 * input the person did not write; `metadata.synthetic` is the older automation
 * marker. Messages that are not input, and untagged notices, have no origin.
 */
export function messageOrigin(message: OriginMessage): MessageOrigin | undefined {
  if (message.type !== 'user' && message.type !== 'synthetic') return undefined
  if (message.origin) return message.origin
  if (message.type !== 'user') return undefined
  return { kind: message.metadata?.synthetic === true ? 'automation' : 'user' }
}

/** Whether a user-role message was really written by the person. */
export function isPersonMessage(message: OriginMessage): boolean {
  return message.type === 'user' && messageOrigin(message)?.kind === 'user'
}

/** The sender name every client shows for a resolved origin. */
export function messageOriginName(origin: MessageOrigin, harnessName = 'Harness'): string {
  switch (origin.kind) {
    case 'user':
      return 'You'
    case 'agent':
      return 'Agent'
    case 'automation':
      return 'Automation'
    case 'harness':
      return harnessName
  }
}

export type BackgroundTaskStatus = 'completed' | 'failed' | 'stopped'

/** The result of background work, stored under `metadata.backgroundTask`. */
export type BackgroundTask = {
  status?: BackgroundTaskStatus
  taskID?: string
  toolUseID?: string
  outputFile?: string
  /** The command line that started the work, when the harness recorded it. */
  command?: string
  note?: string
  result?: string
}

const BACKGROUND_TEXT_FIELDS = [
  'taskID',
  'toolUseID',
  'outputFile',
  'command',
  'note',
  'result',
] as const

/** Read a background-work notification an adapter attached to a synthetic message. */
export function readBackgroundTask(message: OriginMessage): BackgroundTask | undefined {
  if (message.type !== 'synthetic') return undefined
  const value = message.metadata?.backgroundTask
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const task: BackgroundTask = {}
  if (record.status === 'completed' || record.status === 'failed' || record.status === 'stopped') {
    task.status = record.status
  }
  for (const field of BACKGROUND_TEXT_FIELDS) {
    const text = record[field]
    if (typeof text === 'string' && text) task[field] = text
  }
  return task
}

/** A command the person ran, stored under `metadata.command`. */
export type MessageCommand = {
  /** The command name without its leading slash. */
  name: string
  arguments?: string
}

/** Read the command an adapter recorded on the prompt that ran it. */
export function readCommand(message: OriginMessage): MessageCommand | undefined {
  if (message.type !== 'user') return undefined
  const value = message.metadata?.command
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const { name, arguments: args } = value as Record<string, unknown>
  if (typeof name !== 'string' || !name) return undefined
  return { name, ...(typeof args === 'string' && args ? { arguments: args } : {}) }
}
