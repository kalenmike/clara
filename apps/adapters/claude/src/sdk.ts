import { randomUUID, type UUID } from 'node:crypto'
import { THREAD_ID_ENV, type AdapterProbe } from '@clara/adapter-runtime'
import type { ClaraModel, ClaraPlanUsage } from '@clara/api-contract'
import {
  deleteSession as sdkDeleteSession,
  forkSession as sdkForkSession,
  getSessionInfo as sdkGetSessionInfo,
  getSessionMessages as sdkGetSessionMessages,
  listSessions as sdkListSessions,
  query,
  renameSession as sdkRenameSession,
  type CanUseTool,
  type ModelInfo,
  type PermissionResult,
  type PermissionUpdate,
  type SDKMessage,
  type SDKResultMessage,
  type SDKUserMessage,
  type SessionMessage,
} from '@anthropic-ai/claude-agent-sdk'
import type { ClaudeConfig, ClaudePermissionMode } from './config.ts'
import { AdapterError, toAdapterError } from './errors.ts'
import type { ClaudePromptFile } from './prompt-files.ts'
import { toClaudePlanUsage } from './usage.ts'
import { worktreeHooks } from './worktree-hooks.ts'
import {
  detectClaudeInstallation,
  readClaudeAuth,
  readClaudeVersion,
  type ClaudeAuth,
  type ClaudeInstallation,
} from './discover.ts'
import {
  claudeEndpoint,
  discoverOllama,
  isCustomClaudeModel,
  ollamaDefaultModel,
  ollamaModels,
  type ClaudeEndpoint,
  type OllamaCustomRow,
} from './ollama.ts'
import {
  ANTHROPIC_PROVIDER,
  OLLAMA_PROVIDER,
  resolveClaudeProvider,
  type ClaudeProvider,
} from './provider.ts'
import {
  mergeAgents,
  mergeCommands,
  mergePlugins,
  mergeSkills,
  type ClaudeAgentEntry,
  type ClaudeCommandEntry,
  type ClaudePluginEntry,
  type ClaudeSkillEntry,
} from './catalog-merge.ts'
import {
  applyObservedModelLimits,
  DEFAULT_CLAUDE_MODEL_LIMIT,
  extractObservedModelLimits,
  mergeObservedModelLimits,
  type ClaudeObservedModelLimit,
} from './model-limits.ts'
import { ClaudeStreamTranslator, modelUsageOf, usageOf } from './stream.ts'
import { actPermissionMode } from './mode.ts'

export type ClaudeSessionInfo = {
  sessionId: string
  summary: string
  lastModified: number
  createdAt?: number
  customTitle?: string
  firstPrompt?: string
  cwd?: string
  gitBranch?: string
  archived?: boolean
  fileSize?: number
}

export type ClaudeSessionMessage = {
  type: 'user' | 'assistant' | 'system'
  uuid: string
  sessionId: string
  message: unknown
  parentToolUseID: string | null
  parentAgentID: string | null
}

export type ClaudeUsage = {
  input: number
  output: number
  reasoning: number
  cacheRead: number
  cacheWrite: number
}

export type ClaudeContentBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }

export type ClaudeTurnEvent =
  | {
      type: 'init'
      sessionId: string
      model: string
      version: string
      cwd: string
      tools: string[]
      agents: string[]
      commands: string[]
      skills: string[]
      permissionMode: string
      provider: ClaudeProvider
    }
  | {
      type: 'message-start'
      assistantMessageID: string
      model: string
      userMessageID?: string
    }
  | {
      type: 'text-started' | 'text-ended'
      assistantMessageID: string
      ordinal: number
      text?: string
    }
  | {
      type: 'reasoning-started' | 'reasoning-ended'
      assistantMessageID: string
      ordinal: number
      text?: string
    }
  | {
      type: 'text-delta'
      assistantMessageID: string
      ordinal: number
      delta: string
    }
  | {
      type: 'reasoning-delta'
      assistantMessageID: string
      ordinal: number
      delta: string
    }
  | {
      type: 'tool-input-started'
      assistantMessageID: string
      index: number
      toolID: string
      name: string
    }
  | {
      type: 'tool-input-delta'
      assistantMessageID: string
      index: number
      toolID: string
      delta: string
    }
  | {
      type: 'tool-input-ended'
      assistantMessageID: string
      index: number
      toolID: string
      text: string
    }
  | {
      type: 'tool-called'
      assistantMessageID: string
      toolID: string
      name: string
      input: Record<string, unknown>
    }
  | {
      type: 'assistant'
      assistantMessageID: string
      model: string
      content: ClaudeContentBlock[]
      stopReason?: string
      usage?: ClaudeUsage
      aborted: boolean
      userMessageID?: string
    }
  | {
      /** Usage reported so far for one model response (one API call). */
      type: 'usage'
      assistantMessageID: string
      usage: ClaudeUsage
    }
  | {
      type: 'tool-result'
      toolID: string
      content: string
      isError: boolean
    }
  | {
      type: 'result'
      subtype: string
      sessionId: string
      costUsd: number
      usage: ClaudeUsage
      modelUsage: Record<string, ClaudeUsage>
      modelLimits?: Record<string, ClaudeObservedModelLimit>
      errors: string[]
      aborted: boolean
      userMessageID?: string
    }
  | {
      type: 'compact'
      trigger: 'manual' | 'auto'
      preTokens: number
    }
  | {
      type: 'error'
      message: string
      fatal: boolean
    }
  | {
      /** Output of a subagent, which belongs to its own thread. */
      type: 'subagent'
      agentID?: string
      toolUseID: string
      event: ClaudeTurnEvent
    }
  | ClaudeTaskEvent

/**
 * Claude Code task lifecycle: subagents, backgrounded shell commands,
 * monitors, workflows, and MCP tasks. A task can outlive the turn that started
 * it, so these frames arrive with or without an active turn.
 */
export type ClaudeTaskEvent =
  | {
      type: 'task-started'
      taskID: string
      toolUseID?: string
      description: string
      taskType?: string
      subagentType?: string
      workflowName?: string
      /** The subagent whose agent launched this task. */
      parentTaskID?: string
      /** Absent when the CLI does not say; only shells and subagents report it. */
      backgrounded?: boolean
    }
  | {
      type: 'task-updated'
      taskID: string
      status?: 'pending' | 'running' | 'completed' | 'failed' | 'killed' | 'paused'
      description?: string
      backgrounded?: boolean
      error?: string
    }
  | {
      type: 'task-progress'
      taskID: string
      toolUseID?: string
      description: string
      summary?: string
      lastToolName?: string
    }
  | {
      type: 'task-ended'
      taskID: string
      toolUseID?: string
      status: 'completed' | 'failed' | 'stopped'
      summary: string
    }
  | {
      /** Every live background task: replace the tracked set with this one. */
      type: 'tasks-changed'
      tasks: {
        taskID: string
        taskType: string
        description: string
        subagentType?: string
      }[]
    }

export type ClaudePermissionRequest = {
  id: string
  toolName: string
  input: Record<string, unknown>
  toolUseID: string
  suggestions?: unknown[]
  /** Claude Code saves no rule for this request, so it must not offer one. */
  suppressAlwaysAllow?: boolean
  title?: string
  description?: string
  agentID?: string
  signal: AbortSignal
}

export type ClaudePermissionDecision =
  | {
      behavior: 'allow'
      updatedInput?: Record<string, unknown>
      updatedPermissions?: unknown[]
    }
  | { behavior: 'deny'; message: string }

export type ClaudeSessionRequest = {
  sessionId: string
  directory: string
  model?: string
  agent?: string
  permissionMode?: ClaudePermissionMode
  signal?: AbortSignal
  onEvent: (event: ClaudeTurnEvent) => void
  onPermission: (request: ClaudePermissionRequest) => Promise<ClaudePermissionDecision>
  onPermissionMode?: (mode: ClaudePermissionMode) => void
  onStderr?: (chunk: string) => void
  /** The SDK query exited, either from close() or unexpectedly. */
  onExit?: () => void
}

export type ClaudeSendInput = {
  text: string
  files?: ClaudePromptFile[]
  priority?: 'now' | 'next' | 'later'
  /** Add the text to the transcript without asking the model to reply. */
  appendOnly?: boolean
  /** Clara inbox ID, so the transcript user entry keeps the same identity. */
  userMessageID?: string
}

export interface ClaudeSession {
  send(input: ClaudeSendInput): void
  interrupt(): Promise<void>
  setModel(model?: string): Promise<void>
  setPermissionMode(mode: ClaudePermissionMode): Promise<void>
  /** Stop one running task, such as a subagent, and leave the turn alone. */
  stopTask(taskID: string): Promise<void>
  /** Close the streaming input and terminate the Claude Code process. */
  close(): void
}

type ClaudeModelRow = {
  value: string
  name: string
  description?: string
  resolvedModel?: string
  family?: string
  capabilities?: ClaraModel['capabilities']
  limit?: ClaraModel['limit']
  cost?: ClaraModel['cost']
  status?: ClaraModel['status']
  enabled?: boolean
}

export type ClaudeCatalog = {
  provider: ClaudeProvider
  defaultModel?: string
  models: ClaudeModelRow[]
  agents: ClaudeAgentEntry[]
  commands: ClaudeCommandEntry[]
  skills: ClaudeSkillEntry[]
  plugins: ClaudePluginEntry[]
  tools: string[]
  /** Slash commands bound to the local terminal, hidden from remote surfaces. */
  terminalCommands: string[]
}

export interface ClaudeGateway {
  probe(timeoutMs?: number): Promise<AdapterProbe>
  auth(): Promise<ClaudeAuth | undefined>
  installation(): ClaudeInstallation | undefined
  provider(): ClaudeProvider
  defaultModel(): string | undefined
  listSessions(input: {
    directory?: string
    includeWorktrees?: boolean
  }): Promise<ClaudeSessionInfo[]>
  getSessionInfo(sessionId: string, directory?: string): Promise<ClaudeSessionInfo | undefined>
  getSessionMessages(
    sessionId: string,
    input?: {
      directory?: string
      limit?: number
      offset?: number
      includeSystemMessages?: boolean
    }
  ): Promise<ClaudeSessionMessage[]>
  forkSession(
    sessionId: string,
    input?: { directory?: string; upToMessageId?: string; title?: string }
  ): Promise<string>
  renameSession(sessionId: string, title: string, directory?: string): Promise<void>
  deleteSession(sessionId: string, directory?: string): Promise<void>
  openSession(request: ClaudeSessionRequest): Promise<ClaudeSession>
  catalog(directory: string): Promise<ClaudeCatalog>
  lastInit(): ClaudeCatalog | undefined
  /** Subscription usage, or null when this account has no plan limits. */
  planUsage(): Promise<ClaraPlanUsage | null>
}

const FALLBACK_MODELS: ClaudeModelRow[] = [
  {
    value: 'default',
    name: 'Claude default',
    description: 'The model configured for this account',
  },
  { value: 'sonnet', name: 'Claude Sonnet', description: 'Balanced speed and capability' },
  { value: 'opus', name: 'Claude Opus', description: 'Highest capability' },
  { value: 'haiku', name: 'Claude Haiku', description: 'Fastest responses' },
]

const PROBE_CACHE_MS = 30_000
/** Each usage read starts a Claude Code process, so results are shared. */
const PLAN_USAGE_CACHE_MS = 60_000
const PLAN_USAGE_TIMEOUT_MS = 8_000

class MessageQueue<T> implements AsyncIterable<T> {
  private values: T[] = []
  private waiters: ((result: IteratorResult<T>) => void)[] = []
  private closed = false

  push(value: T): void {
    if (this.closed) return
    const waiter = this.waiters.shift()
    if (waiter) waiter({ value, done: false })
    else this.values.push(value)
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    for (const waiter of this.waiters.splice(0)) {
      waiter({ value: undefined as never, done: true })
    }
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const value = this.values.shift()
        if (value !== undefined) return Promise.resolve({ value, done: false })
        if (this.closed) return Promise.resolve({ value: undefined as never, done: true })
        return new Promise((resolve) => this.waiters.push(resolve))
      },
      return: () => {
        this.close()
        return Promise.resolve({ value: undefined as never, done: true })
      },
    }
  }
}

/** The Agent SDK access point. Only this module imports the Claude SDK. */
export class AgentSdkGateway implements ClaudeGateway {
  private readonly config: ClaudeConfig
  private cachedProbe?: { at: number; value: AdapterProbe }
  private cachedAuth?: { at: number; value: ClaudeAuth | undefined }
  private cachedInstallation?: ClaudeInstallation
  private catalogValue?: ClaudeCatalog
  private catalogAt = 0
  private observedModelLimits: Record<string, ClaudeObservedModelLimit> = {}
  private providerValue?: ClaudeProvider
  private defaultModelValue?: string
  private endpointValue?: ClaudeEndpoint
  private cachedPlanUsage?: { at: number; value: ClaraPlanUsage | null }
  private planUsageRead?: Promise<ClaraPlanUsage | null>

  constructor(config: ClaudeConfig) {
    this.config = config
  }

  private endpoint(): ClaudeEndpoint {
    return (this.endpointValue ??= claudeEndpoint(this.config))
  }

  installation(): ClaudeInstallation | undefined {
    if (!this.cachedInstallation) {
      this.cachedInstallation = detectClaudeInstallation(this.config.claudePath)
    }
    return this.cachedInstallation
  }

  provider(): ClaudeProvider {
    return (
      this.providerValue ??
      resolveClaudeProvider({
        configured: this.config.provider,
        baseUrl: this.endpoint().baseUrl,
      })
    )
  }

  defaultModel(): string | undefined {
    return this.defaultModelValue ?? this.config.model ?? this.endpoint().model
  }

  async probe(timeoutMs = 2_000): Promise<AdapterProbe> {
    const now = Date.now()
    if (this.cachedProbe && now - this.cachedProbe.at < PROBE_CACHE_MS) {
      return this.cachedProbe.value
    }
    const started = Date.now()
    const installation = this.installation()
    if (!installation) {
      return this.cacheProbe({
        ok: false,
        latencyMs: Date.now() - started,
        code: 'unreachable',
        message:
          'Claude Code was not found. Install it on this machine or pass --claude-path to the adapter installer.',
      })
    }

    const version = await readClaudeVersion(installation.binary, timeoutMs)
    if (!version) {
      return this.cacheProbe({
        ok: false,
        latencyMs: Date.now() - started,
        code: 'unreachable',
        message: `Claude Code did not answer at ${installation.binary}`,
      })
    }

    const auth = await this.auth()
    if (auth && !auth.loggedIn) {
      return this.cacheProbe({
        ok: false,
        latencyMs: Date.now() - started,
        code: 'auth',
        version,
        message: 'Claude Code is not signed in on this machine. Run `claude auth login`.',
      })
    }

    return this.cacheProbe({
      ok: true,
      latencyMs: Date.now() - started,
      code: 'ok',
      version,
    })
  }

  async auth(): Promise<ClaudeAuth | undefined> {
    const now = Date.now()
    if (this.cachedAuth && now - this.cachedAuth.at < PROBE_CACHE_MS) return this.cachedAuth.value
    const installation = this.installation()
    const value = installation ? await readClaudeAuth(installation.binary) : undefined
    if (this.providerValue?.id !== OLLAMA_PROVIDER.id) {
      this.providerValue = resolveClaudeProvider({
        configured: this.config.provider,
        ...(value?.apiProvider ? { apiProvider: value.apiProvider } : {}),
        baseUrl: this.endpoint().baseUrl,
      })
    }
    this.cachedAuth = { at: Date.now(), value }
    return value
  }

  async listSessions(input: {
    directory?: string
    includeWorktrees?: boolean
  }): Promise<ClaudeSessionInfo[]> {
    try {
      const sessions = await sdkListSessions({
        ...(input.directory ? { dir: input.directory } : {}),
        includeWorktrees: input.includeWorktrees ?? false,
      })
      return sessions.map(toSessionInfo)
    } catch (cause) {
      throw toAdapterError(cause)
    }
  }

  async getSessionInfo(
    sessionId: string,
    directory?: string
  ): Promise<ClaudeSessionInfo | undefined> {
    try {
      const session = await sdkGetSessionInfo(sessionId, directory ? { dir: directory } : {})
      return session ? toSessionInfo(session) : undefined
    } catch (cause) {
      throw toAdapterError(cause)
    }
  }

  async getSessionMessages(
    sessionId: string,
    input?: {
      directory?: string
      limit?: number
      offset?: number
      includeSystemMessages?: boolean
    }
  ): Promise<ClaudeSessionMessage[]> {
    try {
      const messages = await sdkGetSessionMessages(sessionId, {
        ...(input?.directory ? { dir: input.directory } : {}),
        ...(input?.limit !== undefined ? { limit: input.limit } : {}),
        ...(input?.offset !== undefined ? { offset: input.offset } : {}),
        includeSystemMessages: input?.includeSystemMessages ?? true,
      })
      return messages.map(toSessionMessage)
    } catch (cause) {
      throw toAdapterError(cause)
    }
  }

  async forkSession(
    sessionId: string,
    input?: { directory?: string; upToMessageId?: string; title?: string }
  ): Promise<string> {
    try {
      const result = await sdkForkSession(sessionId, {
        ...(input?.directory ? { dir: input.directory } : {}),
        ...(input?.upToMessageId ? { upToMessageId: input.upToMessageId } : {}),
        ...(input?.title ? { title: input.title } : {}),
      })
      return result.sessionId
    } catch (cause) {
      throw toAdapterError(cause)
    }
  }

  async renameSession(sessionId: string, title: string, directory?: string): Promise<void> {
    try {
      await sdkRenameSession(sessionId, title, directory ? { dir: directory } : {})
    } catch (cause) {
      throw toAdapterError(cause)
    }
  }

  async deleteSession(sessionId: string, directory?: string): Promise<void> {
    try {
      await sdkDeleteSession(sessionId, directory ? { dir: directory } : {})
    } catch (cause) {
      throw toAdapterError(cause)
    }
  }

  async openSession(request: ClaudeSessionRequest): Promise<ClaudeSession> {
    const installation = this.installation()
    const endpoint = this.endpoint()
    const existing = await this.getSessionInfo(request.sessionId, request.directory).catch(
      () => undefined
    )
    const queue = new MessageQueue<SDKUserMessage>()
    const abort = new AbortController()
    const unlink = request.signal ? linkAbort(request.signal, abort) : () => {}
    const translator = new ClaudeStreamTranslator()
    let interrupted = false
    let awaitingResult = false
    let closed = false

    const options: Parameters<typeof query>[0]['options'] = {
      cwd: request.directory,
      includePartialMessages: true,
      forwardSubagentText: true,
      permissionPrompts: this.config.permissionPrompts ?? 'host',
      permissionMode:
        request.permissionMode ?? this.config.permissionMode ?? actPermissionMode(this.config),
      abortController: abort,
      canUseTool: this.permissionHandler(request.onPermission),
      env: {
        ...process.env,
        CLAUDE_AGENT_SDK_CLIENT_APP: 'clara-adapter-claude/0.1.0',
        [THREAD_ID_ENV]: request.sessionId,
        ...(endpoint.baseUrl ? { ANTHROPIC_BASE_URL: endpoint.baseUrl } : {}),
      },
      hooks: worktreeHooks(request.sessionId),
      stderr: (chunk) => request.onStderr?.(chunk),
      ...(existing ? { resume: request.sessionId } : { sessionId: request.sessionId }),
      ...(request.model ? { model: request.model } : {}),
      ...(request.agent ? { agent: request.agent } : {}),
      ...(this.config.maxTurns ? { maxTurns: this.config.maxTurns } : {}),
      ...(this.config.maxBudgetUsd ? { maxBudgetUsd: this.config.maxBudgetUsd } : {}),
      ...(this.config.additionalDirectories
        ? { additionalDirectories: this.config.additionalDirectories }
        : {}),
      ...(this.config.allowDangerouslySkipPermissions ||
      this.config.permissionMode === 'bypassPermissions'
        ? { allowDangerouslySkipPermissions: true }
        : {}),
      // In a Bun-compiled adapter the SDK cannot resolve its optional native
      // package, so always use the binary this adapter detected.
      ...(installation ? { pathToClaudeCodeExecutable: installation.binary } : {}),
    }

    const live = query({ prompt: queue, options })
    const finish = () => {
      if (closed) return
      closed = true
      queue.close()
      unlink()
      try {
        live.close()
      } catch {
        // The SDK query is already closed.
      }
    }

    void (async () => {
      try {
        for await (const message of live) {
          if (message.type === 'result') {
            awaitingResult = false
            interrupted = false
          }
          this.translate(message, request, translator, () => interrupted)
        }
        if (!closed && !interrupted && awaitingResult) {
          request.onEvent({
            type: 'error',
            message: 'Claude Code ended without a result',
            fatal: true,
          })
        }
      } catch (cause) {
        if (!closed && !isAbortError(cause)) {
          request.onEvent({ type: 'error', message: messageOf(cause), fatal: true })
        }
      } finally {
        finish()
        request.onExit?.()
      }
    })()

    return {
      send: (input) => {
        if (closed) return
        queue.push(makeUserMessage(input, input.priority ?? 'next', input.appendOnly === true))
        if (!input.appendOnly) {
          awaitingResult = true
          interrupted = false
        }
      },
      interrupt: async () => {
        if (closed) return
        interrupted = true
        try {
          await live.interrupt()
        } catch (cause) {
          if (!isAbortError(cause)) throw toAdapterError(cause)
        }
      },
      setModel: async (model) => {
        if (closed) return
        try {
          await live.setModel(model)
        } catch (cause) {
          throw toAdapterError(cause)
        }
      },
      setPermissionMode: async (mode) => {
        if (closed) return
        try {
          await live.setPermissionMode(mode)
        } catch (cause) {
          throw toAdapterError(cause)
        }
      },
      stopTask: async (taskID) => {
        if (closed) return
        try {
          await live.stopTask(taskID)
        } catch (cause) {
          throw toAdapterError(cause)
        }
      },
      close: () => finish(),
    }
  }

  async catalog(directory: string): Promise<ClaudeCatalog> {
    if (this.catalogValue && Date.now() - this.catalogAt < 60_000) return this.catalogValue
    return this.readCatalog(directory)
  }

  lastInit(): ClaudeCatalog | undefined {
    return this.catalogValue
  }

  async planUsage(): Promise<ClaraPlanUsage | null> {
    // Claude plan limits only apply to requests that reach Anthropic directly.
    if (this.provider().id !== ANTHROPIC_PROVIDER.id) return null
    const cached = this.cachedPlanUsage
    if (cached && Date.now() - cached.at < PLAN_USAGE_CACHE_MS) return cached.value
    this.planUsageRead ??= this.readPlanUsage()
      .then((value) => {
        this.cachedPlanUsage = { at: Date.now(), value }
        return value
      })
      .finally(() => {
        this.planUsageRead = undefined
      })
    return this.planUsageRead
  }

  /** Ask a short-lived Claude Code process for `/usage` data. No prompt is sent. */
  private async readPlanUsage(): Promise<ClaraPlanUsage | null> {
    const abort = new AbortController()
    const installation = this.installation()
    // The control channel closes with the input, so hold it open for the read.
    const input = new MessageQueue<SDKUserMessage>()
    let deadline: NodeJS.Timeout | undefined
    let live: ReturnType<typeof query> | undefined
    try {
      live = query({
        prompt: input,
        options: {
          permissionPrompts: 'none',
          abortController: abort,
          persistSession: false,
          // Account data needs no project settings or MCP servers.
          settingSources: ['user'],
          strictMcpConfig: true,
          ...(installation ? { pathToClaudeCodeExecutable: installation.binary } : {}),
        },
      })
      const usage = await Promise.race([
        live.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
        new Promise<never>((_, reject) => {
          deadline = setTimeout(
            () => reject(new AdapterError(504, 'timeout', 'Claude Code did not report plan usage')),
            PLAN_USAGE_TIMEOUT_MS
          )
        }),
      ])
      return toClaudePlanUsage(usage, ANTHROPIC_PROVIDER.id)
    } catch (cause) {
      throw toAdapterError(cause)
    } finally {
      if (deadline) clearTimeout(deadline)
      input.close()
      abort.abort()
      await live?.return(undefined).catch(() => {})
    }
  }

  private async readCatalog(directory: string): Promise<ClaudeCatalog> {
    const endpoint = this.endpoint()
    const [ollama, cli] = await Promise.all([
      discoverOllama(endpoint.baseUrl, { authToken: endpoint.authToken }),
      this.readClaudeCatalog(directory, endpoint.baseUrl),
    ])

    const provider = ollama
      ? this.config.provider
        ? resolveClaudeProvider({ configured: this.config.provider })
        : OLLAMA_PROVIDER
      : (cli?.provider ??
        resolveClaudeProvider({
          configured: this.config.provider,
          baseUrl: endpoint.baseUrl,
        }))
    const defaultModel = ollama
      ? ollamaDefaultModel(ollama.models, endpoint.model)
      : (cli?.defaultModel ?? endpoint.model)

    const catalog: ClaudeCatalog = ollama
      ? {
          provider,
          ...(defaultModel ? { defaultModel } : {}),
          models: ollamaModels(
            ollama.models,
            cli?.models.filter(isCustomClaudeModel).map(customRow) ?? []
          ),
          agents: cli?.agents ?? [],
          commands: cli?.commands ?? [],
          skills: cli?.skills ?? [],
          plugins: cli?.plugins ?? [],
          tools: cli?.tools ?? [],
          terminalCommands: cli?.terminalCommands ?? [],
        }
      : (cli ?? this.fallbackCatalog(provider, defaultModel))

    // A live turn is the only source for skills, plugins, and terminal-only
    // commands. Keep what it learned when a later catalog probe cannot report
    // them (the SDK initialization result omits those fields).
    const live = this.catalogValue
    if (live && catalog.skills.length === 0) catalog.skills = live.skills
    if (live && catalog.plugins.length === 0) catalog.plugins = live.plugins
    if (live && catalog.tools.length === 0) catalog.tools = live.tools
    if (live && catalog.terminalCommands.length === 0) {
      catalog.terminalCommands = live.terminalCommands
    }
    catalog.models = applyObservedModelLimits(
      catalog.models,
      this.observedModelLimits,
      DEFAULT_CLAUDE_MODEL_LIMIT
    )

    this.providerValue = provider
    this.defaultModelValue = defaultModel
    this.catalogValue = catalog
    this.catalogAt = Date.now()
    return catalog
  }

  private async readClaudeCatalog(
    directory: string,
    baseUrl: string | undefined
  ): Promise<ClaudeCatalog | undefined> {
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 8_000)
    const installation = this.installation()
    let deadline: NodeJS.Timeout | undefined
    let live: ReturnType<typeof query> | undefined
    try {
      live = query({
        prompt: (async function* empty() {})(),
        options: {
          cwd: directory,
          permissionPrompts: 'none',
          abortController: abort,
          env: {
            ...process.env,
            ...(baseUrl ? { ANTHROPIC_BASE_URL: baseUrl } : {}),
          },
          ...(installation ? { pathToClaudeCodeExecutable: installation.binary } : {}),
        },
      })
      const init = await Promise.race([
        live.initializationResult(),
        new Promise<never>((_, reject) => {
          deadline = setTimeout(
            () => reject(new AdapterError(504, 'timeout', 'Claude Code did not start')),
            8_000
          )
        }),
      ])
      const provider = resolveClaudeProvider({
        configured: this.config.provider,
        ...(init.account?.apiProvider ? { apiProvider: init.account.apiProvider } : {}),
        baseUrl,
      })
      return {
        provider,
        ...(this.config.model ? { defaultModel: this.config.model } : {}),
        models:
          init.models.length > 0
            ? init.models.map(toModelRow)
            : provider.id === ANTHROPIC_PROVIDER.id
              ? FALLBACK_MODELS
              : [],
        agents: init.agents.map((agent) => ({
          name: agent.name,
          description: agent.description,
          ...(agent.model ? { model: agent.model } : {}),
        })),
        commands: init.commands.map((command) => ({
          name: command.name,
          description: command.description,
        })),
        skills: [],
        plugins: [],
        tools: [],
        terminalCommands: [],
      }
    } catch {
      return undefined
    } finally {
      clearTimeout(timer)
      if (deadline) clearTimeout(deadline)
      abort.abort()
      await live?.return(undefined).catch(() => {})
    }
  }

  private fallbackCatalog(provider = this.provider(), model?: string): ClaudeCatalog {
    return {
      provider,
      ...(model ? { defaultModel: model } : {}),
      models: provider.id === ANTHROPIC_PROVIDER.id ? FALLBACK_MODELS : [],
      agents: [],
      commands: [],
      skills: [],
      plugins: [],
      tools: [],
      terminalCommands: [],
    }
  }

  private permissionHandler(onPermission: ClaudeSessionRequest['onPermission']): CanUseTool {
    return async (toolName, input, options) => {
      if ((this.config.permissionPrompts ?? 'host') === 'none') {
        return {
          behavior: 'deny',
          message: 'Claude Code approvals are disabled on this adapter',
        } satisfies PermissionResult
      }
      const decision = await raceAbort(
        onPermission({
          id: randomUUID(),
          toolName,
          input,
          toolUseID: options.toolUseID,
          ...(options.suggestions ? { suggestions: options.suggestions } : {}),
          ...(options.suppressAlwaysAllowRule ? { suppressAlwaysAllow: true } : {}),
          ...(options.title ? { title: options.title } : {}),
          ...(options.description ? { description: options.description } : {}),
          ...(options.agentID ? { agentID: options.agentID } : {}),
          signal: options.signal,
        }),
        options.signal
      )
      if (decision.behavior === 'deny') {
        return { behavior: 'deny', message: decision.message } satisfies PermissionResult
      }
      return {
        behavior: 'allow',
        updatedInput: decision.updatedInput ?? input,
        ...(decision.updatedPermissions && decision.updatedPermissions.length > 0
          ? { updatedPermissions: decision.updatedPermissions as PermissionUpdate[] }
          : {}),
      } satisfies PermissionResult
    }
  }

  private translate(
    message: SDKMessage,
    request: ClaudeSessionRequest,
    translator: ClaudeStreamTranslator,
    interrupted: () => boolean
  ) {
    switch (message.type) {
      case 'system':
        if (message.subtype === 'init') {
          const provider = this.provider()
          request.onEvent({
            type: 'init',
            sessionId: message.session_id,
            model: message.model,
            version: message.claude_code_version,
            cwd: message.cwd,
            tools: message.tools,
            agents: message.agents ?? [],
            commands: message.slash_commands ?? [],
            skills: message.skills ?? [],
            permissionMode: message.permissionMode,
            provider,
          })
          if (message.permissionMode) {
            request.onPermissionMode?.(message.permissionMode)
          }
          const base = this.catalogValue ?? this.fallbackCatalog(provider)
          const previous = {
            ...base,
            models: applyObservedModelLimits(
              base.models,
              this.observedModelLimits,
              DEFAULT_CLAUDE_MODEL_LIMIT
            ),
          }
          const commands = mergeCommands(previous.commands, message.slash_commands ?? [])
          this.catalogValue = {
            ...previous,
            provider,
            agents: mergeAgents(previous.agents, message.agents ?? []),
            commands,
            skills: mergeSkills(previous.skills, message.skills ?? [], commands),
            plugins: mergePlugins(previous.plugins, message.plugins ?? []),
            tools: message.tools ?? previous.tools,
            terminalCommands: message.terminal_slash_commands ?? previous.terminalCommands,
          }
          return
        }
        if (message.subtype === 'status' && message.permissionMode) {
          request.onPermissionMode?.(message.permissionMode)
        }
        if (message.subtype === 'compact_boundary') {
          request.onEvent({
            type: 'compact',
            trigger: message.compact_metadata.trigger,
            preTokens: message.compact_metadata.pre_tokens,
          })
          return
        }
        {
          const task = translateTaskMessage(message)
          if (task) request.onEvent(task)
        }
        return

      case 'stream_event':
        // Subagents are translated from their completed messages below.
        if (message.parent_tool_use_id) return
        this.emit(request, translator.streamEvent(message))
        return

      case 'assistant': {
        const events = translator.assistant(message, interrupted())
        this.emit(request, message.parent_tool_use_id ? subagentEvents(message, events) : events)
        return
      }

      case 'user': {
        const events = toolResults(message)
        this.emit(request, message.parent_tool_use_id ? subagentEvents(message, events) : events)
        return
      }

      case 'result':
        this.translateResult(message, request, interrupted())
        return

      default:
        return
    }
  }

  private emit(request: ClaudeSessionRequest, events: ClaudeTurnEvent[]): void {
    for (const event of events) request.onEvent(event)
  }

  private translateResult(
    message: SDKResultMessage,
    request: ClaudeSessionRequest,
    aborted: boolean
  ) {
    const usage = usageOf(message.usage)
    const modelUsage: Record<string, ClaudeUsage> = {}
    for (const [model, value] of Object.entries(message.modelUsage)) {
      modelUsage[model] = modelUsageOf(value)
    }
    const modelLimits = extractObservedModelLimits(message.modelUsage)
    this.observeModelLimits(modelLimits)
    request.onEvent({
      type: 'result',
      subtype: message.subtype,
      sessionId: message.session_id,
      costUsd: message.total_cost_usd ?? 0,
      usage,
      modelUsage,
      modelLimits,
      errors: 'errors' in message ? message.errors : [],
      aborted: aborted || message.subtype === 'error_during_execution',
      ...(message.user_message_uuid ? { userMessageID: message.user_message_uuid } : {}),
    })
  }

  private observeModelLimits(observed: Record<string, ClaudeObservedModelLimit>): void {
    if (Object.keys(observed).length === 0) return
    const merged = mergeObservedModelLimits(this.observedModelLimits, observed)
    if (!merged.changed) return
    this.observedModelLimits = merged.limits
    if (this.catalogValue) {
      this.catalogValue = {
        ...this.catalogValue,
        models: applyObservedModelLimits(
          this.catalogValue.models,
          this.observedModelLimits,
          DEFAULT_CLAUDE_MODEL_LIMIT
        ),
      }
    }
    // Re-read the catalog on the next /models call so the new limits surface.
    this.catalogAt = 0
  }

  private cacheProbe(value: AdapterProbe): AdapterProbe {
    this.cachedProbe = { at: Date.now(), value }
    return value
  }
}

function toolResults(message: Pick<SDKUserMessage, 'message'>): ClaudeTurnEvent[] {
  const content = message.message.content
  if (typeof content === 'string') return []
  return content.flatMap((block) =>
    block.type === 'tool_result'
      ? [
          {
            type: 'tool-result' as const,
            toolID: block.tool_use_id,
            content: toolResultText(block.content),
            isError: block.is_error === true,
          },
        ]
      : []
  )
}

/**
 * Address a subagent's output to its own thread. Without this its tool calls
 * read as the parent's, and open a turn on the parent while it is idle.
 */
export function subagentEvents(
  message: { parent_tool_use_id: string | null; agent_id?: string },
  events: readonly ClaudeTurnEvent[]
): ClaudeTurnEvent[] {
  const toolUseID = message.parent_tool_use_id
  if (!toolUseID) return []
  return events
    .filter((event) => event.type === 'assistant' || event.type === 'tool-result')
    .map((event) => ({
      type: 'subagent',
      ...(message.agent_id ? { agentID: message.agent_id } : {}),
      toolUseID,
      event,
    }))
}

type SDKSystemMessageUnion = Extract<SDKMessage, { type: 'system' }>

/**
 * Translate one task lifecycle frame. Ambient tasks are housekeeping the CLI
 * asks hosts to keep out of activity indicators, so they are dropped here.
 */
export function translateTaskMessage(message: SDKSystemMessageUnion): ClaudeTaskEvent | undefined {
  switch (message.subtype) {
    case 'task_started':
      if (message.ambient === true) return undefined
      return {
        type: 'task-started',
        taskID: message.task_id,
        ...(message.tool_use_id ? { toolUseID: message.tool_use_id } : {}),
        description: message.description,
        ...(message.task_type ? { taskType: message.task_type } : {}),
        ...(message.subagent_type ? { subagentType: message.subagent_type } : {}),
        ...(message.workflow_name ? { workflowName: message.workflow_name } : {}),
        ...(message.parent_task_id ? { parentTaskID: message.parent_task_id } : {}),
        ...(message.is_backgrounded !== undefined ? { backgrounded: message.is_backgrounded } : {}),
      }
    case 'task_updated':
      return {
        type: 'task-updated',
        taskID: message.task_id,
        ...(message.patch.status ? { status: message.patch.status } : {}),
        ...(message.patch.description ? { description: message.patch.description } : {}),
        ...(message.patch.is_backgrounded !== undefined
          ? { backgrounded: message.patch.is_backgrounded }
          : {}),
        ...(message.patch.error ? { error: message.patch.error } : {}),
      }
    case 'task_progress':
      return {
        type: 'task-progress',
        taskID: message.task_id,
        ...(message.tool_use_id ? { toolUseID: message.tool_use_id } : {}),
        description: message.description,
        ...(message.summary ? { summary: message.summary } : {}),
        ...(message.last_tool_name ? { lastToolName: message.last_tool_name } : {}),
      }
    case 'task_notification':
      return {
        type: 'task-ended',
        taskID: message.task_id,
        ...(message.tool_use_id ? { toolUseID: message.tool_use_id } : {}),
        status: message.status,
        summary: message.summary,
      }
    case 'background_tasks_changed':
      return {
        type: 'tasks-changed',
        tasks: message.tasks
          .filter((task) => task.ambient !== true)
          .map((task) => ({
            taskID: task.task_id,
            taskType: task.task_type,
            description: task.description,
            ...(task.subagent_type ? { subagentType: task.subagent_type } : {}),
          })),
      }
    default:
      return undefined
  }
}

/**
 * Only append-only input is marked synthetic. Claude Code can label synthetic
 * text as not from the user, which would undercut an approval the person gave.
 */
export function makeUserMessage(
  request: { text: string; files?: ClaudePromptFile[]; userMessageID?: string },
  priority: 'now' | 'next' | 'later',
  appendOnly = false
): SDKUserMessage {
  const files = request.files ?? []
  const mentions = files.flatMap((file) => (file.type === 'mention' ? [file.text] : []))
  const blocks = files.flatMap((file) => (file.type === 'mention' ? [] : [file]))
  const text = [request.text, ...mentions].filter((part) => part.trim().length > 0).join('\n\n')
  // Claude Code looks for slash commands and @ mentions in the last text block.
  const content =
    blocks.length > 0 ? [...blocks, ...(text ? [{ type: 'text' as const, text }] : [])] : text
  return {
    type: 'user',
    message: { role: 'user', content },
    parent_tool_use_id: null,
    priority,
    ...(appendOnly ? { isSynthetic: true, shouldQuery: false } : {}),
    // Clara inbox IDs are generated with randomUUID, so they are valid UUIDs.
    uuid: (request.userMessageID ?? randomUUID()) as UUID,
  }
}

function toSessionInfo(session: {
  sessionId: string
  summary: string
  lastModified: number
  createdAt?: number
  customTitle?: string
  firstPrompt?: string
  cwd?: string
  gitBranch?: string
  archived?: boolean
  fileSize?: number
}): ClaudeSessionInfo {
  return {
    sessionId: session.sessionId,
    summary: session.summary,
    lastModified: session.lastModified,
    ...(session.createdAt !== undefined ? { createdAt: session.createdAt } : {}),
    ...(session.customTitle ? { customTitle: session.customTitle } : {}),
    ...(session.firstPrompt ? { firstPrompt: session.firstPrompt } : {}),
    ...(session.cwd ? { cwd: session.cwd } : {}),
    ...(session.gitBranch ? { gitBranch: session.gitBranch } : {}),
    ...(session.archived !== undefined ? { archived: session.archived } : {}),
    ...(session.fileSize !== undefined ? { fileSize: session.fileSize } : {}),
  }
}

function toSessionMessage(message: SessionMessage): ClaudeSessionMessage {
  return {
    type: message.type,
    uuid: message.uuid,
    sessionId: message.session_id,
    message: message.message,
    parentToolUseID: message.parent_tool_use_id,
    parentAgentID: message.parent_agent_id,
  }
}

function toModelRow(model: ModelInfo): ClaudeModelRow {
  return {
    value: model.value,
    name: model.displayName,
    description: model.description,
    ...(model.resolvedModel ? { resolvedModel: model.resolvedModel } : {}),
  }
}

function customRow(model: ClaudeModelRow): OllamaCustomRow {
  return {
    value: model.value,
    name: model.name,
    ...(model.description ? { description: model.description } : {}),
    ...(model.resolvedModel ? { resolvedModel: model.resolvedModel } : {}),
  }
}

function toolResultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((block) => {
      if (!block || typeof block !== 'object') return ''
      const record = block as Record<string, unknown>
      return record.type === 'text' && typeof record.text === 'string' ? record.text : ''
    })
    .filter(Boolean)
    .join('\n')
}

function linkAbort(source: AbortSignal, target: AbortController): () => void {
  if (source.aborted) {
    target.abort()
    return () => {}
  }
  const abort = () => target.abort()
  source.addEventListener('abort', abort, { once: true })
  return () => source.removeEventListener('abort', abort)
}

async function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) throw new AdapterError(499, 'aborted', 'The permission request was aborted')
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      signal.addEventListener(
        'abort',
        () => reject(new AdapterError(499, 'aborted', 'The permission request was aborted')),
        { once: true }
      )
    }),
  ])
}

function isAbortError(cause: unknown): boolean {
  return cause instanceof Error && cause.name === 'AbortError'
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
