import type {
  ClaraThreadInboxUser,
  ClaraThreadMessageAssistant,
  ClaraThreadMessageAssistantReasoning,
  ClaraThreadMessageAssistantText,
  ClaraThreadMessageAssistantTool,
  ClaraThreadMessage,
  ClaraThreadMessageUser,
  ClaraThreadStatus,
  ClaraTokenUsage,
  ClaraThreadContextUsage,
  ClaraJsonValue,
  ClaraToolContent,
  ClaraEvent,
} from '@clara/api-contract'
function inboxDraftToMessage(item: ClaraThreadInboxUser): ClaraThreadMessageUser {
  return {
    id: item.id,
    metadata: item.payload.metadata,
    time: item.time,
    text: item.payload.text,
    files: item.payload.files,
    agents: item.payload.agents,
    skills: item.payload.skills,
    type: 'user',
  }
}

export type ChatSnapshot = {
  messages: ClaraThreadMessage[]
  /** User messages delivered to the harness but not yet in the transcript. */
  sent: ClaraThreadMessageUser[]
  status: ClaraThreadStatus
  cost: number
  tokens?: ClaraTokenUsage
  contextUsage?: ClaraThreadContextUsage
  revision: number
  /** Bumped only when an older page is merged, so the list can anchor itself. */
  historyRevision: number
  /** Whether an older page can still be fetched for this thread. */
  hasOlder: boolean
}

type HistoryState = {
  cursor: string | null
  pages: number
  replaceOnHydrate: boolean
  /** Incremented when cached pages must be discarded, so stale requests are ignored. */
  generation: number
}

const EMPTY: ChatSnapshot = {
  messages: [],
  sent: [],
  status: { type: 'idle' },
  cost: 0,
  revision: 0,
  historyRevision: 0,
  hasOlder: false,
}

function isAssistant(message: ClaraThreadMessage): message is ClaraThreadMessageAssistant {
  return message.type === 'assistant'
}

type AssistantPart = ClaraThreadMessageAssistant['content'][number]

/**
 * Snapshots share every message and part they did not change, so a subscriber
 * can compare by identity. Nothing below may write to an object it was given:
 * each helper returns a new message, or the same one when nothing changed.
 */
function withPart(
  message: ClaraThreadMessageAssistant,
  index: number,
  part: AssistantPart
): ClaraThreadMessageAssistant {
  const content = [...message.content]
  // A part can arrive ahead of the ones before it; hold their places.
  while (content.length < index) content.push({ type: 'text', text: '' })
  content[index] = part
  return { ...message, content }
}

/** Replace the streamed part at `ordinal`, starting it when it is not there yet. */
function patchStreamed<
  Part extends ClaraThreadMessageAssistantText | ClaraThreadMessageAssistantReasoning,
>(
  message: ClaraThreadMessageAssistant,
  ordinal: number,
  create: () => Part,
  patch: (part: Part) => Part
): ClaraThreadMessageAssistant {
  const existing = message.content[ordinal] as Part | undefined
  const next = patch(existing ?? create())
  return next === existing ? message : withPart(message, ordinal, next)
}

function findTool(message: ClaraThreadMessageAssistant, id: string) {
  return message.content.find(
    (part): part is ClaraThreadMessageAssistantTool => part.type === 'tool' && part.id === id
  )
}

/** Replace the tool call `id`. A missing call, or an unchanged one, changes nothing. */
function patchTool(
  message: ClaraThreadMessageAssistant,
  id: string,
  patch: (tool: ClaraThreadMessageAssistantTool) => ClaraThreadMessageAssistantTool
): ClaraThreadMessageAssistant {
  const index = message.content.findIndex((part) => part.type === 'tool' && part.id === id)
  if (index === -1) return message
  const tool = message.content[index] as ClaraThreadMessageAssistantTool
  const next = patch(tool)
  return next === tool ? message : withPart(message, index, next)
}

function appendPart(
  message: ClaraThreadMessageAssistant,
  part: AssistantPart
): ClaraThreadMessageAssistant {
  return { ...message, content: [...message.content, part] }
}

/** Merge a page into the transcript without duplicating messages or reordering time. */
function mergeMessages(
  existing: ClaraThreadMessage[],
  incoming: ClaraThreadMessage[]
): ClaraThreadMessage[] {
  if (existing.length === 0) return incoming
  if (incoming.length === 0) return existing

  const byID = new Map(existing.map((message) => [message.id, message]))
  for (const message of incoming) byID.set(message.id, message)
  return [...byID.values()].sort((a, b) => a.time.created - b.time.created)
}

/**
 * The transcript trails the live stream: a call whose input is still streaming
 * is not written yet. While a run is active, keep the calls it has not caught up
 * with, or their later events would find nothing to update.
 */
function keepLiveTools(
  live: ClaraThreadMessage[],
  incoming: ClaraThreadMessage[]
): ClaraThreadMessage[] {
  const liveByID = new Map(live.map((message) => [message.id, message]))
  return incoming.map((message) => {
    const current = liveByID.get(message.id)
    if (!current || !isAssistant(current) || !isAssistant(message)) return message
    const missing = current.content.filter(
      (part) => part.type === 'tool' && !findTool(message, part.id)
    )
    return missing.length > 0 ? { ...message, content: [...message.content, ...missing] } : message
  })
}

export class ChatStore {
  private snapshots = new Map<string, ChatSnapshot>()
  private histories = new Map<string, HistoryState>()
  private listeners = new Map<string, Set<() => void>>()
  private pending = new Set<string>()
  private readonly scheduleNotifyTask: (callback: () => void) => void

  constructor(scheduleNotify?: (callback: () => void) => void) {
    this.scheduleNotifyTask =
      scheduleNotify ??
      ((callback) => {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(callback)
        else setTimeout(callback, 16)
      })
  }

  getSnapshot = (threadID: string): ChatSnapshot => this.snapshots.get(threadID) ?? EMPTY

  subscribe = (threadID: string, listener: () => void) => {
    let listeners = this.listeners.get(threadID)
    if (!listeners) {
      listeners = new Set()
      this.listeners.set(threadID, listeners)
    }
    listeners.add(listener)
    return () => {
      listeners?.delete(listener)
      if (listeners?.size === 0) this.listeners.delete(threadID)
    }
  }

  hydrate(threadID: string, messages: ClaraThreadMessage[], cursor: string | null) {
    const previous = this.snapshots.get(threadID)
    const history = this.histories.get(threadID)
    const replace = !previous || !history || history.replaceOnHydrate
    const pages = replace ? 0 : (history?.pages ?? 0)
    const nextCursor = pages === 0 ? cursor : (history?.cursor ?? null)

    this.histories.set(threadID, {
      cursor: nextCursor,
      pages,
      replaceOnHydrate: false,
      generation: history?.generation ?? 0,
    })
    const running = previous !== undefined && previous.status.type !== 'idle'
    const incoming = running ? keepLiveTools(previous.messages, messages) : messages
    // Before the first page, the snapshot holds only what the stream delivered.
    const unsaved =
      running && !history
        ? previous.messages.filter((message) => isAssistant(message) && !message.time.completed)
        : []
    const hydrated = mergeMessages(replace ? unsaved : previous.messages, incoming)
    const ids = new Set(hydrated.map((message) => message.id))
    this.snapshots.set(threadID, {
      messages: hydrated,
      // Keep a delivered prompt until the transcript owns its ID.
      sent: (previous?.sent ?? []).filter((message) => !ids.has(message.id)),
      status: previous?.status ?? { type: 'idle' },
      cost: previous?.cost ?? 0,
      tokens: previous?.tokens,
      contextUsage: previous?.contextUsage,
      revision: (previous?.revision ?? 0) + 1,
      historyRevision: previous?.historyRevision ?? 0,
      hasOlder: nextCursor !== null,
    })
    this.scheduleNotify(threadID)
  }

  /** Add a page that is older than everything already in the snapshot. */
  prependOlder(
    threadID: string,
    messages: ClaraThreadMessage[],
    cursor: string | null,
    generation: number
  ) {
    const history = this.histories.get(threadID)
    if (!history || history.generation !== generation) return

    const previous = this.snapshots.get(threadID) ?? EMPTY
    this.histories.set(threadID, {
      cursor,
      pages: history.pages + 1,
      replaceOnHydrate: false,
      generation: history.generation,
    })
    this.snapshots.set(threadID, {
      ...previous,
      messages: mergeMessages(previous.messages, messages),
      hasOlder: cursor !== null,
      revision: previous.revision + 1,
      historyRevision: previous.historyRevision + 1,
    })
    this.scheduleNotify(threadID)
  }

  /**
   * A staged rollback hides the boundary message and everything after it. The
   * server still returns those rows until the rollback is committed, so every
   * view trims locally from the same boundary.
   */
  applyRevert(threadID: string, messageID: string) {
    const snapshot = this.snapshots.get(threadID) ?? EMPTY
    const index = snapshot.messages.findIndex((message) => message.id === messageID)
    const sentBoundary = snapshot.sent.find((message) => message.id === messageID)
    if (index === -1 && !sentBoundary) return

    const boundary =
      index === -1 ? sentBoundary?.time.created : snapshot.messages[index]?.time.created
    const created = boundary ?? Number.POSITIVE_INFINITY
    this.update(threadID, (current) => ({
      ...current,
      messages: index === -1 ? current.messages : current.messages.slice(0, index),
      sent: current.sent.filter((message) => message.time.created < created),
    }))
  }

  /** The cursor and generation that identify the next older page. */
  getOlderPage(threadID: string) {
    const history = this.histories.get(threadID)
    return { cursor: history?.cursor ?? null, generation: history?.generation ?? 0 }
  }

  /**
   * Forget paginated history without dropping the visible transcript yet. The
   * next head refetch replaces it, which matters after compaction or a revert.
   */
  resetHistory(threadID: string) {
    const previous = this.snapshots.get(threadID)
    this.histories.set(threadID, {
      cursor: null,
      pages: 0,
      replaceOnHydrate: true,
      generation: (this.histories.get(threadID)?.generation ?? 0) + 1,
    })
    if (!previous) return

    this.snapshots.set(threadID, {
      ...previous,
      hasOlder: false,
      revision: previous.revision + 1,
    })
    this.scheduleNotify(threadID)
  }

  /** History may have changed while the stream was down, so drop every page. */
  resetHistories() {
    for (const threadID of this.snapshots.keys()) this.resetHistory(threadID)
  }

  forget(threadID: string) {
    const hadSnapshot = this.snapshots.delete(threadID)
    this.histories.delete(threadID)
    if (hadSnapshot) this.scheduleNotify(threadID)
  }

  /** Drop every cached thread, used when the client points at a different server. */
  reset() {
    const threads = [...this.snapshots.keys()]
    this.snapshots.clear()
    this.histories.clear()
    this.pending.clear()
    for (const threadID of threads) this.scheduleNotify(threadID)
  }

  setUsage(threadID: string, cost: number, tokens?: ClaraTokenUsage) {
    this.update(threadID, (snapshot) => ({ ...snapshot, cost, tokens }))
  }

  /**
   * Keep a delivered prompt visible while the harness writes it to the
   * transcript. The transcript entry carries the same message ID, so hydration
   * replaces it instead of adding a duplicate.
   */
  deliverUser(threadID: string, item: ClaraThreadInboxUser) {
    const message = inboxDraftToMessage(item)
    this.update(threadID, (snapshot) => {
      if (snapshot.messages.some((existing) => existing.id === message.id)) return snapshot
      if (snapshot.sent.some((existing) => existing.id === message.id)) return snapshot
      return { ...snapshot, sent: [...snapshot.sent, message] }
    })
  }

  /**
   * Reconcile the run state with the server's active-thread map. The event
   * stream is live-only, so a terminal event can be missed while a thread opens
   * or a stream is re-created. Every successful active-thread fetch is
   * therefore a chance to correct a stale label, not a one-shot seed. A live
   * event still provides the richer `retry` state when both agree a run is
   * active.
   */
  seedStatus(threadID: string, status: ClaraThreadStatus) {
    const previous = this.snapshots.get(threadID) ?? EMPTY
    const busy = previous.status.type !== 'idle'
    if (busy === (status.type !== 'idle')) return
    this.update(threadID, (snapshot) => ({ ...snapshot, status }))
  }

  dispatch(event: ClaraEvent) {
    const data = 'data' in event ? (event.data as { threadID?: string }) : undefined
    const threadID = data?.threadID
    if (!threadID) return

    switch (event.type) {
      case 'thread.inbox.delivered':
        if (event.data.item?.type === 'user') this.deliverUser(threadID, event.data.item)
        return

      case 'thread.inbox.cancelled': {
        // A cancelled prompt was never accepted, so it must not look sent.
        const { inboxID } = event.data
        this.update(threadID, (snapshot) => ({
          ...snapshot,
          sent: snapshot.sent.filter((message) => message.id !== inboxID),
        }))
        return
      }

      case 'thread.step.started':
        this.update(threadID, (snapshot) => {
          const messages = [...snapshot.messages]
          const index = messages.findIndex(
            (message) => message.id === event.data.assistantMessageID
          )
          if (index === -1) {
            messages.push({
              id: event.data.assistantMessageID,
              type: 'assistant',
              time: { created: event.data.started },
              agent: event.data.agent,
              model: event.data.model,
              content: [],
            })
          }
          return { ...snapshot, messages, status: { type: 'busy' } }
        })
        return

      case 'thread.text.started':
      case 'thread.text.delta':
      case 'thread.text.ended':
        this.patchMessage(threadID, event.data.assistantMessageID, (message) =>
          patchStreamed<ClaraThreadMessageAssistantText>(
            message,
            event.data.ordinal,
            () => ({ type: 'text', text: '' }),
            (part) => {
              if (event.type === 'thread.text.ended') return { ...part, text: event.data.text }
              if (event.type === 'thread.text.delta') {
                return { ...part, text: part.text + event.data.delta }
              }
              return part
            }
          )
        )
        return

      case 'thread.reasoning.started':
      case 'thread.reasoning.delta':
      case 'thread.reasoning.ended':
        this.patchMessage(threadID, event.data.assistantMessageID, (message) =>
          patchStreamed<ClaraThreadMessageAssistantReasoning>(
            message,
            event.data.ordinal,
            () => ({ type: 'reasoning', text: '' }),
            (part) => {
              if (event.type === 'thread.reasoning.ended') return { ...part, text: event.data.text }
              if (event.type === 'thread.reasoning.delta') {
                return { ...part, text: part.text + event.data.delta }
              }
              return { ...part, time: { created: event.created } }
            }
          )
        )
        return

      case 'thread.tool.input.started':
        this.patchMessage(threadID, event.data.assistantMessageID, (message) => {
          if (findTool(message, event.data.id)) return message
          return appendPart(message, {
            type: 'tool',
            id: event.data.id,
            name: event.data.name,
            state: { status: 'streaming', input: '' },
            time: { created: event.created },
          })
        })
        return

      case 'thread.tool.input.delta':
        this.patchMessage(threadID, event.data.assistantMessageID, (message) =>
          patchTool(message, event.data.id, (tool) =>
            tool.state.status === 'streaming'
              ? { ...tool, state: { ...tool.state, input: tool.state.input + event.data.delta } }
              : tool
          )
        )
        return

      case 'thread.tool.input.ended':
        this.patchMessage(threadID, event.data.assistantMessageID, (message) =>
          patchTool(message, event.data.id, (tool) => ({
            ...tool,
            state: { status: 'running', input: parseToolInput(event.data.text), metadata: {} },
          }))
        )
        return

      case 'thread.tool.called':
        this.patchMessage(threadID, event.data.assistantMessageID, (message) => {
          if (findTool(message, event.data.id)) {
            return patchTool(message, event.data.id, (tool) => ({
              ...tool,
              state: { status: 'running', input: event.data.input, metadata: {} },
              executed: event.data.executed,
            }))
          }
          return appendPart(message, {
            type: 'tool',
            id: event.data.id,
            name: event.data.name ?? 'tool',
            executed: event.data.executed,
            state: { status: 'running', input: event.data.input, metadata: {} },
            time: { created: event.created },
          })
        })
        return

      case 'thread.tool.progress':
        this.patchMessage(threadID, event.data.assistantMessageID, (message) =>
          patchTool(message, event.data.id, (tool) =>
            tool.state.status === 'running'
              ? {
                  ...tool,
                  state: {
                    ...tool.state,
                    metadata: { ...tool.state.metadata, ...event.data.metadata },
                  },
                }
              : tool
          )
        )
        return

      case 'thread.tool.success':
        this.patchMessage(threadID, event.data.assistantMessageID, (message) =>
          patchTool(message, event.data.id, (tool) => ({
            ...tool,
            state: {
              status: 'completed',
              input: tool.state.status === 'running' ? tool.state.input : {},
              content: event.data.content as [ClaraToolContent, ...ClaraToolContent[]],
              metadata: event.data.metadata ?? {},
            },
            executed: event.data.executed,
            time: { ...tool.time, completed: event.created },
          }))
        )
        return

      case 'thread.tool.failed':
        this.patchMessage(threadID, event.data.assistantMessageID, (message) =>
          patchTool(message, event.data.id, (tool) => ({
            ...tool,
            state: {
              status: 'error',
              input: tool.state.status === 'running' ? tool.state.input : {},
              error: event.data.error,
              content: event.data.content as [ClaraToolContent, ...ClaraToolContent[]] | undefined,
            },
            executed: event.data.executed,
            time: { ...tool.time, completed: event.created },
          }))
        )
        return

      case 'thread.step.failed':
        this.patchMessage(threadID, event.data.assistantMessageID, (message) => ({
          ...message,
          finish: 'error',
          error: event.data.error,
          time: { ...message.time, completed: event.created },
          ...(event.data.cost !== undefined ? { cost: event.data.cost } : {}),
          ...(event.data.tokens ? { tokens: event.data.tokens } : {}),
        }))
        return

      case 'thread.step.ended':
        this.patchMessage(threadID, event.data.assistantMessageID, (message) => ({
          ...message,
          cost: event.data.cost,
          tokens: event.data.tokens,
          finish: event.data.finish,
          time: { ...message.time, completed: event.created },
        }))
        return

      case 'thread.usage.updated':
        this.update(threadID, (snapshot) => ({
          ...snapshot,
          cost: event.data.cost,
          tokens: event.data.tokens,
          contextUsage: event.data.contextUsage,
        }))
        return

      case 'thread.status':
        this.update(threadID, (snapshot) => ({ ...snapshot, status: event.data.status }))
        return

      case 'thread.execution.started':
        this.update(threadID, (snapshot) => ({ ...snapshot, status: { type: 'busy' } }))
        return

      case 'thread.execution.failed':
        this.update(threadID, (snapshot) => {
          const messages = [...snapshot.messages]
          for (let index = messages.length - 1; index >= 0; index -= 1) {
            const message = messages[index]
            if (message.type !== 'assistant') continue
            if (!message.error && !message.time.completed) {
              messages[index] = {
                ...message,
                finish: 'error',
                error: event.data.error,
                time: { ...message.time, completed: event.created },
              }
            }
            break
          }
          return { ...snapshot, messages, status: { type: 'idle' } }
        })
        return

      case 'thread.execution.succeeded':
      case 'thread.execution.interrupted':
      case 'thread.idle':
        this.update(threadID, (snapshot) => ({ ...snapshot, status: { type: 'idle' } }))
        return

      default:
        return
    }
  }

  private patchMessage(
    threadID: string,
    messageID: string,
    patch: (message: ClaraThreadMessageAssistant) => ClaraThreadMessageAssistant
  ) {
    this.update(threadID, (snapshot) => {
      const index = snapshot.messages.findIndex((message) => message.id === messageID)
      if (index === -1) {
        const message = patch({
          id: messageID,
          type: 'assistant',
          time: { created: Date.now() },
          agent: '',
          model: { id: '', providerID: '' },
          content: [],
        })
        return { ...snapshot, messages: [...snapshot.messages, message] }
      }

      const current = snapshot.messages[index]
      if (!isAssistant(current)) return snapshot
      const next = patch(current)
      if (next === current) return snapshot
      const messages = [...snapshot.messages]
      messages[index] = next
      return { ...snapshot, messages }
    })
  }

  /**
   * Apply a change that returns a new snapshot and leaves the old one intact.
   * Returning the snapshot it was given means nothing changed, so no listener
   * runs and every message keeps its identity.
   */
  private update(threadID: string, update: (snapshot: ChatSnapshot) => ChatSnapshot) {
    const previous = this.snapshots.get(threadID) ?? EMPTY
    const next = update(previous)
    if (next === previous) return
    this.snapshots.set(threadID, {
      ...next,
      revision: previous.revision + 1,
    })
    this.scheduleNotify(threadID)
  }

  private scheduleNotify(threadID: string) {
    if (this.pending.has(threadID)) return
    this.pending.add(threadID)
    this.scheduleNotifyTask(() => {
      this.pending.delete(threadID)
      this.listeners.get(threadID)?.forEach((listener) => listener())
    })
  }
}

export const chatStore = new ChatStore()

function parseToolInput(text: string): Record<string, ClaraJsonValue> {
  try {
    return JSON.parse(text) as Record<string, ClaraJsonValue>
  } catch {
    return { raw: text }
  }
}
