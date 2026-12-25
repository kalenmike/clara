/**
 * The parts of the Agent Client Protocol (version 1) this adapter uses, as
 * `agy acp` 1.6 sends them. Everything from the process is untrusted, so
 * optional fields stay optional even where the protocol requires them.
 */
export type AcpContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }
  | { type: 'resource_link'; uri: string; name: string; mimeType?: string }
  | { type: 'resource'; resource: { uri: string; text: string; mimeType?: string } }

export type AcpToolContent = {
  type?: string
  content?: { type?: string; text?: string; data?: string; mimeType?: string }
  path?: string
  oldText?: string | null
  newText?: string
}

export type AcpToolCall = {
  toolCallId: string
  /** Antigravity's own tool name; the protocol only has a display title. */
  name?: string
  title?: string
  kind?: string
  status?: 'pending' | 'in_progress' | 'completed' | 'failed'
  args?: Record<string, unknown>
  rawInput?: Record<string, unknown>
  rawOutput?: unknown
  content?: AcpToolContent[] | null
}

export type AcpTurnUsage = {
  inputTokens?: number
  outputTokens?: number
  cachedReadTokens?: number
  cachedWriteTokens?: number
  thoughtTokens?: number
  totalTokens?: number
}

export type AcpCommand = { name: string; description?: string }

export type AcpConfigOption = {
  id: string
  currentValue?: string
  options?: { value: string; name?: string; description?: string }[]
}

export type AcpUpdate = { sessionUpdate: string } & Partial<AcpToolCall> & {
    messageId?: string
    availableCommands?: AcpCommand[]
    configOptions?: AcpConfigOption[]
    used?: number
    size?: number
    _meta?: { antigravity?: { turnUsage?: AcpTurnUsage } }
  }

export type AcpSessionState = {
  sessionId: string
  models?: { availableModels?: { modelId: string; name?: string }[] }
  configOptions?: AcpConfigOption[]
}

export type AcpSessionInfo = {
  sessionId: string
  cwd: string
  title?: string
  updatedAt?: string
}

export type AcpPromptResult = { stopReason?: string; usage?: AcpTurnUsage }

export type AcpPermissionOption = { optionId: string; name?: string; kind?: string }

export type AcpPermissionParams = {
  sessionId: string
  toolCall: AcpToolCall
  options: AcpPermissionOption[]
}

export type AcpSchemaProperty = {
  type?: string
  title?: string
  description?: string
  default?: unknown
  enum?: string[]
  oneOf?: { const: string; title?: string; description?: string }[]
  items?: { enum?: string[]; anyOf?: { const: string; title?: string }[] }
}

export type AcpElicitationParams = {
  sessionId?: string
  message?: string
  requestedSchema?: {
    properties?: Record<string, AcpSchemaProperty>
    required?: string[]
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
