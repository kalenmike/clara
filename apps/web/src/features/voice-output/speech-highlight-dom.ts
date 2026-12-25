import {
  speechHighlight,
  speechWordStarted,
  type SpeechHighlightSnapshot,
} from './speech-highlight'

const rootsByMessage = new Map<string, Set<HTMLElement>>()
let unsubscribe: (() => void) | undefined

function applyRoot(root: HTMLElement, snapshot: SpeechHighlightSnapshot | null): void {
  const tokens = root.querySelectorAll<HTMLElement>('[data-speech-token]')
  if (!snapshot) {
    for (const token of tokens) token.removeAttribute('data-speech-state')
    return
  }

  const started = snapshot.words.filter((word) => speechWordStarted(word, snapshot.elapsed))
  for (const token of tokens) {
    const start = Number(token.getAttribute('data-speech-start'))
    const end = Number(token.getAttribute('data-speech-end'))
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue
    const spoken = started.some((word) => word.startOffset < end && word.endOffset > start)
    token.setAttribute('data-speech-state', spoken ? 'spoken' : 'pending')
  }
}

function applyAll(snapshot: SpeechHighlightSnapshot | null): void {
  for (const [messageId, roots] of rootsByMessage) {
    const matching = snapshot?.messageId === messageId ? snapshot : null
    for (const root of roots) applyRoot(root, matching)
  }
}

function ensureSubscribed(): void {
  if (unsubscribe) return
  unsubscribe = speechHighlight.subscribe((snapshot) => {
    applyAll(snapshot)
  })
}

function releaseIfIdle(): void {
  if (rootsByMessage.size > 0 || !unsubscribe) return
  unsubscribe()
  unsubscribe = undefined
}

/**
 * Track one rendered Markdown root for word highlighting. The root's token
 * spans receive pending/spoken state immediately from the current speech
 * snapshot, and whenever the audio clock crosses a word boundary afterwards.
 */
export function registerSpeechHighlightRoot(messageId: string, root: HTMLElement): () => void {
  let roots = rootsByMessage.get(messageId)
  if (!roots) {
    roots = new Set()
    rootsByMessage.set(messageId, roots)
  }
  roots.add(root)
  ensureSubscribed()

  const current = speechHighlight.getSnapshot()
  applyRoot(root, current?.messageId === messageId ? current : null)

  return () => {
    const currentRoots = rootsByMessage.get(messageId)
    if (!currentRoots) return
    currentRoots.delete(root)
    for (const token of root.querySelectorAll<HTMLElement>('[data-speech-token]')) {
      token.removeAttribute('data-speech-state')
    }
    if (currentRoots.size === 0) rootsByMessage.delete(messageId)
    releaseIfIdle()
  }
}
