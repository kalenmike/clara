import type {
  ChatSnapshot,
  ClaraEvent,
  ClaraSessionMessage,
  ClaraSessionMessageAssistantTool,
} from '@clara/sdk'

export function write(line = ''): void {
  process.stdout.write(`${line}\n`)
}

export function writeError(line = ''): void {
  process.stderr.write(`${line}\n`)
}

/** The session an event belongs to, when the event carries one. */
export function sessionIDOf(event: ClaraEvent): string | undefined {
  if (!('data' in event)) return undefined
  return readSessionID(event.data)
}

export function isBusyEvent(event: ClaraEvent): boolean {
  if (event.type === 'session.execution.started') return true
  return event.type === 'session.status' && event.data.status.type !== 'idle'
}

export function isIdleEvent(event: ClaraEvent): boolean {
  switch (event.type) {
    case 'session.execution.succeeded':
    case 'session.execution.failed':
    case 'session.execution.interrupted':
    case 'session.idle':
      return true
    case 'session.status':
      return event.data.status.type === 'idle'
    default:
      return false
  }
}

/** One compact transcript line per stored message part. */
export function formatMessage(message: ClaraSessionMessage): string[] {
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

/** Live output for the selected session. Deltas are folded into `ended` lines. */
export function describeLiveEvent(event: ClaraEvent, sessionID: string): string[] {
  if (sessionIDOf(event) !== sessionID) return []

  switch (event.type) {
    case 'session.execution.started':
      return ['[busy] working…']
    case 'session.text.ended':
      return prefixLines('assistant> ', event.data.text)
    case 'session.reasoning.ended':
      return prefixLines('thinking> ', event.data.text)
    case 'session.tool.input.started':
      return [`[tool] ${event.data.name}`]
    case 'session.tool.success':
      return [`[tool] ${event.data.id} done`]
    case 'session.tool.failed':
      return [`[tool] ${event.data.id} failed: ${event.data.error.message}`]
    case 'session.step.failed':
      return [`[error] ${event.data.error.message}`]
    case 'session.execution.succeeded':
      return ['[idle] done']
    case 'session.execution.failed':
      return [`[idle] failed: ${event.data.error.message}`]
    case 'session.execution.interrupted':
      return ['[idle] interrupted']
    case 'session.status':
      return [`[status] ${event.data.status.type}`]
    default:
      return []
  }
}

function formatAssistant(message: Extract<ClaraSessionMessage, { type: 'assistant' }>): string[] {
  const lines: string[] = []
  for (const part of message.content) {
    if (part.type === 'text') lines.push(...prefixLines('assistant> ', part.text))
    else if (part.type === 'reasoning') lines.push(...prefixLines('thinking> ', part.text))
    else lines.push(formatTool(part))
  }
  if (message.error) lines.push(`error> ${message.error.message}`)
  return lines
}

function formatTool(tool: ClaraSessionMessageAssistantTool): string {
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

function readSessionID(data: unknown): string | undefined {
  if (!data || typeof data !== 'object' || !('sessionID' in data)) return undefined
  const value = (data as { sessionID?: unknown }).sessionID
  return typeof value === 'string' ? value : undefined
}
