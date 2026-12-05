import type {
  ChatSnapshot,
  ClaraEvent,
  ClaraThreadMessage,
  ClaraThreadMessageAssistantTool,
} from '@clara/sdk'

export function write(line = ''): void {
  process.stdout.write(`${line}\n`)
}

export function writeError(line = ''): void {
  process.stderr.write(`${line}\n`)
}

/** The thread an event belongs to, when the event carries one. */
export function threadIDOf(event: ClaraEvent): string | undefined {
  if (!('data' in event)) return undefined
  return readThreadID(event.data)
}

export function isBusyEvent(event: ClaraEvent): boolean {
  if (event.type === 'thread.execution.started') return true
  return event.type === 'thread.status' && event.data.status.type !== 'idle'
}

export function isIdleEvent(event: ClaraEvent): boolean {
  switch (event.type) {
    case 'thread.execution.succeeded':
    case 'thread.execution.failed':
    case 'thread.execution.interrupted':
    case 'thread.idle':
      return true
    case 'thread.status':
      return event.data.status.type === 'idle'
    default:
      return false
  }
}

/** One compact transcript line per stored message part. */
export function formatMessage(message: ClaraThreadMessage): string[] {
  switch (message.type) {
    case 'user':
      return prefixLines('you> ', message.text)
    case 'synthetic':
      return prefixLines('synthetic> ', message.text)
    case 'system':
      return prefixLines('system> ', message.text)
    case 'skill':
      return [`[skill] ${message.name}`]
    case 'shell':
      return [`[shell] ${message.command} (${message.status})`]
    case 'agent-switched':
      return [`[agent] ${message.agent}`]
    case 'model-switched':
      return [`[model] ${message.model.id}`]
    case 'location-switched':
      return [`[location] ${message.location.directory}`]
    case 'assistant':
      return formatAssistant(message)
    case 'compaction':
      return [
        message.status === 'failed'
          ? `[compaction] failed: ${message.error.message}`
          : `[compaction] ${message.status}`,
      ]
    case 'idle':
      return [`[idle] ${message.outcome}${message.error ? `: ${message.error.message}` : ''}`]
    default:
      return []
  }
}

export function printTranscript(snapshot: ChatSnapshot): void {
  const messages = [...snapshot.sent, ...snapshot.messages]
  if (messages.length === 0) {
    write('(no messages yet)')
    return
  }
  for (const message of messages) {
    for (const line of formatMessage(message)) write(line)
  }
}

/** Live output for the selected thread. Deltas are folded into `ended` lines. */
export function describeLiveEvent(event: ClaraEvent, threadID: string): string[] {
  if (threadIDOf(event) !== threadID) return []

  switch (event.type) {
    case 'thread.execution.started':
      return ['[busy] working…']
    case 'thread.text.ended':
      return prefixLines('assistant> ', event.data.text)
    case 'thread.reasoning.ended':
      return prefixLines('thinking> ', event.data.text)
    case 'thread.tool.input.started':
      return [`[tool] ${event.data.name}`]
    case 'thread.tool.success':
      return [`[tool] ${event.data.id} done`]
    case 'thread.tool.failed':
      return [`[tool] ${event.data.id} failed: ${event.data.error.message}`]
    case 'thread.step.failed':
      return [`[error] ${event.data.error.message}`]
    case 'thread.execution.succeeded':
      return ['[idle] done']
    case 'thread.execution.failed':
      return [`[idle] failed: ${event.data.error.message}`]
    case 'thread.execution.interrupted':
      return ['[idle] interrupted']
    case 'thread.status':
      return [`[status] ${event.data.status.type}`]
    default:
      return []
  }
}

function formatAssistant(message: Extract<ClaraThreadMessage, { type: 'assistant' }>): string[] {
  const lines: string[] = []
  for (const part of message.content) {
    if (part.type === 'text') lines.push(...prefixLines('assistant> ', part.text))
    else if (part.type === 'reasoning') lines.push(...prefixLines('thinking> ', part.text))
    else lines.push(formatTool(part))
  }
  if (message.error) lines.push(`error> ${message.error.message}`)
  return lines
}

function formatTool(tool: ClaraThreadMessageAssistantTool): string {
  switch (tool.state.status) {
    case 'streaming':
      return `[tool] ${tool.name} (streaming)`
    case 'running':
      return `[tool] ${tool.name} (running)`
    case 'completed':
      return `[tool] ${tool.name} (completed)`
    case 'error':
      return `[tool] ${tool.name} (failed: ${tool.state.error.message})`
  }
}

function prefixLines(prefix: string, text: string): string[] {
  const value = text.trimEnd()
  if (!value) return []
  return value.split('\n').map((line) => `${prefix}${line}`)
}

function readThreadID(data: unknown): string | undefined {
  if (!data || typeof data !== 'object' || !('threadID' in data)) return undefined
  const value = (data as { threadID?: unknown }).threadID
  return typeof value === 'string' ? value : undefined
}
