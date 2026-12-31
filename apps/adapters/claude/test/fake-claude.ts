import type { ClaraPlanUsage } from '@clara/api-contract'
import type { ClaudePermissionMode } from '../src/config.ts'
import type {
  ClaudeCatalog,
  ClaudeGateway,
  ClaudeSendInput,
  ClaudeSession,
  ClaudeSessionInfo,
  ClaudeSessionMessage,
  ClaudeSessionRequest,
  ClaudeTurnEvent,
} from '../src/sdk.ts'
import type { ClaudeProvider } from '../src/provider.ts'

export type Script = (
  request: ClaudeSessionRequest,
  emit: (event: ClaudeTurnEvent) => void,
  input: ClaudeSendInput
) => void | Promise<void>

type FakeSession = {
  request: ClaudeSessionRequest
  closed: boolean
}

export class FakeClaudeGateway implements ClaudeGateway {
  sessions: ClaudeSessionInfo[] = []
  messages: ClaudeSessionMessage[] = []
  opened: ClaudeSessionRequest[] = []
  sends: { sessionId: string; input: ClaudeSendInput }[] = []
  closedSessions: string[] = []
  interrupts: string[] = []
  stoppedTasks: { sessionId: string; taskID: string }[] = []
  models: { sessionId: string; model?: string }[] = []
  permissionModes: { sessionId: string; mode: ClaudePermissionMode }[] = []
  forkInputs: {
    sessionId: string
    input?: { directory?: string; upToMessageId?: string; title?: string }
  }[] = []
  projectsDirectory?: string
  script?: Script
  interruptScript?: Script
  stopTaskError?: string
  providerValue: ClaudeProvider = { id: 'anthropic', name: 'Anthropic' }
  defaultModelValue?: string
  planUsageValue: ClaraPlanUsage | null = null
  private readonly live = new Map<string, FakeSession>()

  async probe() {
    return { ok: true, latencyMs: 1, code: 'ok', version: '2.1.325' }
  }

  async auth() {
    return {
      loggedIn: true,
      authMethod: 'oauth',
      ...(this.projectsDirectory ? { projectsDirectory: this.projectsDirectory } : {}),
    }
  }

  installation() {
    return { binary: '/usr/local/bin/claude', source: 'path' as const }
  }

  provider(): ClaudeProvider {
    return this.providerValue
  }

  defaultModel(): string | undefined {
    return this.defaultModelValue
  }

  async listSessions() {
    return this.sessions
  }

  async getSessionInfo(sessionId: string) {
    return this.sessions.find((session) => session.sessionId === sessionId)
  }

  async getSessionMessages() {
    return this.messages
  }

  async forkSession(
    sessionId: string,
    input?: { directory?: string; upToMessageId?: string; title?: string }
  ) {
    this.forkInputs.push({ sessionId, input })
    return 'forked-session'
  }

  async renameSession() {}

  async deleteSession() {}

  async openSession(request: ClaudeSessionRequest): Promise<ClaudeSession> {
    this.opened.push(request)
    const state: FakeSession = { request, closed: false }
    this.live.set(request.sessionId, state)
    const emit = (event: ClaudeTurnEvent) => {
      if (!state.closed) request.onEvent(event)
    }
    return {
      send: (input) => {
        if (state.closed) return
        this.sends.push({ sessionId: request.sessionId, input })
        if (this.script) {
          void Promise.resolve()
            .then(() => this.script?.(request, emit, input))
            .catch(() => {})
        }
      },
      interrupt: async () => {
        if (state.closed) return
        this.interrupts.push(request.sessionId)
        if (this.interruptScript) {
          await Promise.resolve(this.interruptScript(request, emit, { text: '' })).catch(() => {})
        }
      },
      setModel: async (model) => {
        this.models.push({ sessionId: request.sessionId, model })
      },
      setPermissionMode: async (mode) => {
        this.permissionModes.push({ sessionId: request.sessionId, mode })
      },
      stopTask: async (taskID) => {
        if (this.stopTaskError) throw new Error(this.stopTaskError)
        this.stoppedTasks.push({ sessionId: request.sessionId, taskID })
      },
      close: () => {
        if (state.closed) return
        state.closed = true
        if (this.live.get(request.sessionId) === state) this.live.delete(request.sessionId)
        this.closedSessions.push(request.sessionId)
        request.onExit?.()
      },
    }
  }

  /** Simulate an SDK process exit while a session is live. */
  exitSession(sessionId: string, error?: string): boolean {
    const state = this.live.get(sessionId)
    if (!state) return false
    state.closed = true
    this.live.delete(sessionId)
    if (error) state.request.onEvent({ type: 'error', message: error, fatal: true })
    state.request.onExit?.()
    return true
  }

  activeSessions(): string[] {
    return [...this.live.keys()]
  }

  async catalog(): Promise<ClaudeCatalog> {
    return {
      provider: this.providerValue,
      ...(this.defaultModelValue ? { defaultModel: this.defaultModelValue } : {}),
      models: [],
      agents: [],
      commands: [],
      skills: [],
      plugins: [],
      tools: [],
      terminalCommands: [],
    }
  }

  async planUsage(): Promise<ClaraPlanUsage | null> {
    return this.planUsageValue
  }

  lastInit(): ClaudeCatalog | undefined {
    return undefined
  }
}
