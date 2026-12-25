import type { ClaraEvent, ClaraThreadMessage } from '@clara/api-contract'

/** The raw Markdown text of an assistant reply that can be read aloud. */
export function speakableAssistantText(message: ClaraThreadMessage): string | null {
  if (message.type !== 'assistant') return null
  const text = message.content
    .filter((part): part is Extract<typeof part, { type: 'text' }> => part.type === 'text')
    .map((part) => part.text)
    .join('\n')
    .trim()
  return text || null
}

/** A reply is final once its step ended or failed; streaming steps are not. */
function isFinalizedAssistantMessage(message: ClaraThreadMessage): boolean {
  return (
    message.type === 'assistant' &&
    (message.time.completed !== undefined || message.finish !== undefined)
  )
}

/**
 * The assistant message a live completion event finalized in the open thread,
 * if any. Live completion is observed directly so a history refetch cannot
 * swallow a reply that finished while the thread was on screen.
 */
export function autoSpeakEventMessage(
  event: ClaraEvent,
  activeThreadID: string | null
): string | undefined {
  if (!activeThreadID) return undefined
  if (event.type !== 'thread.step.ended' && event.type !== 'thread.step.failed') return undefined
  if (event.data.threadID !== activeThreadID) return undefined
  return event.data.assistantMessageID
}

/** Terminal turn events that do not name a specific assistant message. */
export function isAutoSpeakSettleEvent(event: ClaraEvent, activeThreadID: string | null): boolean {
  if (!activeThreadID) return false
  if (
    event.type !== 'thread.idle' &&
    event.type !== 'thread.execution.succeeded' &&
    event.type !== 'thread.execution.failed' &&
    event.type !== 'thread.execution.interrupted'
  ) {
    return false
  }
  return event.data.threadID === activeThreadID
}

export type AutoSpeakState = {
  threadID: string | null

  /** Finalized assistant IDs already accounted for, by thread. */
  seenByThread: Readonly<Record<string, ReadonlySet<string>>>
}

export function createAutoSpeakState(): AutoSpeakState {
  return { threadID: null, seenByThread: {} }
}

function addSeen(state: AutoSpeakState, threadID: string, ids: readonly string[]): AutoSpeakState {
  if (ids.length === 0) return state
  const current = state.seenByThread[threadID] ?? new Set<string>()
  let changed = false
  const next = new Set(current)
  for (const id of ids) {
    if (next.has(id)) continue
    next.add(id)
    changed = true
  }
  if (!changed) return state
  return {
    ...state,
    seenByThread: { ...state.seenByThread, [threadID]: next },
  }
}

/** Mark finalized replies already in history as seen without speaking them. */
export function baselineAutoSpeak(
  state: AutoSpeakState,
  threadID: string,
  messages: readonly ClaraThreadMessage[]
): AutoSpeakState {
  const ids = messages
    .filter((message) => isFinalizedAssistantMessage(message))
    .map((message) => message.id)
  return addSeen(state, threadID, ids)
}

export function markAutoSpeakSeen(
  state: AutoSpeakState,
  threadID: string,
  messageID: string
): AutoSpeakState {
  return addSeen(state, threadID, [messageID])
}

export function isAutoSpeakSeen(
  state: AutoSpeakState,
  threadID: string,
  messageID: string
): boolean {
  return state.seenByThread[threadID]?.has(messageID) ?? false
}

export type AutoSpeakInput = {
  threadID: string | null
  messages: readonly ClaraThreadMessage[]
  /** Speak only while voice output is enabled, available, and always-speak is on. */
  speak: boolean
  activeMessageID?: string | null
}

export type AutoSpeakResult = {
  state: AutoSpeakState
  /** The active thread moved away from a thread that could have been speaking. */
  stop: boolean
  message?: { threadID: string; messageID: string; text: string }
}

/**
 * Resolve a live completion event against the transcript. Missing or empty
 * content is left unseen so the rendered snapshot can still speak it later.
 */
export function autoSpeakEventResult(
  state: AutoSpeakState,
  event: ClaraEvent,
  activeThreadID: string | null,
  messages: readonly ClaraThreadMessage[]
): AutoSpeakResult {
  const messageID = autoSpeakEventMessage(event, activeThreadID)
  if (!activeThreadID || !messageID) return { state, stop: false }
  if (isAutoSpeakSeen(state, activeThreadID, messageID)) return { state, stop: false }
  const message = messages.find((candidate) => candidate.id === messageID)
  if (!message) return { state, stop: false }
  const text = speakableAssistantText(message)
  if (!text) return { state, stop: false }
  return {
    state: markAutoSpeakSeen(state, activeThreadID, messageID),
    stop: false,
    message: { threadID: activeThreadID, messageID, text },
  }
}

/**
 * Settle a finished turn even when the completion event did not name a message
 * or mark the assistant step final. Picks the newest assistant reply with text
 * and marks every assistant step in the turn as seen.
 */
export function autoSpeakSettleResult(
  state: AutoSpeakState,
  activeThreadID: string | null,
  messages: readonly ClaraThreadMessage[]
): AutoSpeakResult {
  if (!activeThreadID) return { state, stop: false }
  const assistantIDs = messages
    .filter((message) => message.type === 'assistant')
    .map((message) => message.id)
  let candidate: { messageID: string; text: string } | undefined
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (!message || message.type !== 'assistant') continue
    const text = speakableAssistantText(message)
    if (!text) continue
    candidate = { messageID: message.id, text }
    break
  }
  // A live snapshot can settle before the reply text arrives (for example when
  // the harness's text reaches the client through the history refresh). Do not
  // mark an empty turn seen or its later hydrated text can never speak.
  if (!candidate) return { state, stop: false }
  const next = addSeen(state, activeThreadID, assistantIDs)
  if (isAutoSpeakSeen(state, activeThreadID, candidate.messageID)) {
    return { state: next, stop: false }
  }
  return {
    state: next,
    stop: false,
    message: { threadID: activeThreadID, ...candidate },
  }
}

/**
 * Observe the active thread's messages. Existing finalized history is marked
 * seen on entry; only a finalized reply that arrives afterwards is spoken.
 */
export function syncAutoSpeak(state: AutoSpeakState, input: AutoSpeakInput): AutoSpeakResult {
  const { threadID, messages, speak, activeMessageID } = input
  if (threadID !== state.threadID) {
    const moved: AutoSpeakState = { ...state, threadID }
    const next = threadID ? baselineAutoSpeak(moved, threadID, messages) : moved
    return { state: next, stop: state.threadID !== null }
  }
  if (!threadID) return { state, stop: false }

  const seen = state.seenByThread[threadID] ?? new Set<string>()
  const newlySeen: string[] = []
  let candidate: { messageID: string; text: string } | undefined
  for (const message of messages) {
    if (!isFinalizedAssistantMessage(message)) continue
    if (seen.has(message.id) || newlySeen.includes(message.id)) continue
    newlySeen.push(message.id)
    const text = speakableAssistantText(message)
    if (text) candidate = { messageID: message.id, text }
  }
  const next = addSeen(state, threadID, newlySeen)
  if (speak && candidate && candidate.messageID !== activeMessageID) {
    return { state: next, stop: false, message: { threadID, ...candidate } }
  }
  return { state: next, stop: false }
}
