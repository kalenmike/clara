import type { ClaraThreadMessage } from '@clara/api-contract'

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

export type AutoSpeakState = {
  threadID: string | null
  /** Assistant messages already spoken or accounted for, by thread. */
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

/** Mark replies already in history as seen without speaking them. */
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
 * Observe the active thread's rendered messages. Existing finalized history is
 * marked seen on entry; a finalized reply with text that arrives afterwards is
 * spoken once. A finalized message without text stays unseen so the reply can
 * still speak when its text is hydrated a moment later.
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
    const text = speakableAssistantText(message)
    if (!text) continue
    newlySeen.push(message.id)
    candidate = { messageID: message.id, text }
  }
  const next = addSeen(state, threadID, newlySeen)
  if (speak && candidate && candidate.messageID !== activeMessageID) {
    return { state: next, stop: false, message: { threadID, ...candidate } }
  }
  return { state: next, stop: false }
}
