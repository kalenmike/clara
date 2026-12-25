import type { SpeechWord } from './provider'

export type SpeechHighlightSnapshot = {
  utteranceId: string
  messageId: string
  /** Timing words received so far, in playback order. */
  words: readonly SpeechWord[]
  /** Audio position in seconds on the utterance's cumulative timeline. */
  elapsed: number
}

type SpeechSegmentTiming = {
  start: number
  duration: number
  words: readonly SpeechWord[]
}

type SpeechHighlightBeginInput = {
  utteranceId: string
  messageId: string
  /**
   * Optional real playback clock in seconds. Streamed audio supplies its
   * player's position; device playback omits it and anchors on segment arrival.
   */
  clock?: () => number
}

export type SpeechHighlightDriver = {
  begin: (input: SpeechHighlightBeginInput) => void
  segment: (utteranceId: string, segment: SpeechSegmentTiming) => void
  clear: (utteranceId?: string) => void
  reset: () => void
  getSnapshot: () => SpeechHighlightSnapshot | null
  subscribe: (listener: (snapshot: SpeechHighlightSnapshot | null) => void) => () => void
}

type ActiveHighlight = {
  utteranceId: string
  messageId: string
  words: SpeechWord[]
  clock?: () => number
  baseline?: {
    audioStart: number
    receivedAt: number
    duration: number
  }
  timer?: ReturnType<typeof setTimeout>
}

/** A word has started once the audio clock reaches its start time. */
export function speechWordStarted(word: SpeechWord, elapsed: number): boolean {
  return word.start <= elapsed
}

export function startedSpeechWords(snapshot: SpeechHighlightSnapshot): readonly SpeechWord[] {
  return snapshot.words.filter((word) => speechWordStarted(word, snapshot.elapsed))
}

/**
 * Keeps the current audio position of the active message's speech. Device
 * playback anchors the clock when each segment event arrives; streamed
 * playback supplies the audio player's real position through `begin`, so
 * highlighting stays aligned even when segment events arrive ahead of sound.
 */
export function createSpeechHighlightDriver(
  now: () => number = () => performance.now()
): SpeechHighlightDriver {
  let active: ActiveHighlight | null = null
  const listeners = new Set<(snapshot: SpeechHighlightSnapshot | null) => void>()

  const elapsedFor = (current: ActiveHighlight): number => {
    if (current.clock) {
      const value = current.clock()
      return Number.isFinite(value) ? Math.max(0, value) : 0
    }
    const baseline = current.baseline
    if (!baseline) return 0
    const elapsed = Math.max(0, (now() - baseline.receivedAt) / 1000)
    const duration = Math.max(0, baseline.duration)
    return baseline.audioStart + Math.min(duration, elapsed)
  }

  const snapshotOf = (current: ActiveHighlight): SpeechHighlightSnapshot => ({
    utteranceId: current.utteranceId,
    messageId: current.messageId,
    words: current.words,
    elapsed: elapsedFor(current),
  })

  const notify = (): void => {
    const snapshot = active ? snapshotOf(active) : null
    for (const listener of listeners) listener(snapshot)
  }

  const clearTimer = (current: ActiveHighlight): void => {
    if (current.timer === undefined) return
    clearTimeout(current.timer)
    current.timer = undefined
  }

  const scheduleNext = (current: ActiveHighlight): void => {
    if (!current.baseline || current.timer !== undefined) return
    const elapsed = elapsedFor(current)
    const segmentEnd = current.baseline.audioStart + Math.max(0, current.baseline.duration)
    let nextStart: number | undefined
    for (const word of current.words) {
      if (word.start <= elapsed || word.start > segmentEnd) continue
      if (nextStart === undefined || word.start < nextStart) nextStart = word.start
    }
    if (nextStart === undefined) return
    const delay = Math.max(1, Math.ceil((nextStart - elapsed) * 1000))
    current.timer = setTimeout(() => {
      current.timer = undefined
      if (active !== current) return
      notify()
      scheduleNext(current)
    }, delay)
  }

  return {
    begin: ({ utteranceId, messageId, clock }) => {
      if (active) clearTimer(active)
      active = { utteranceId, messageId, words: [], ...(clock ? { clock } : {}) }
      notify()
    },

    segment: (utteranceId, segment) => {
      if (!active || active.utteranceId !== utteranceId) return
      active.words.push(...segment.words)
      active.baseline = {
        audioStart: segment.start,
        receivedAt: now(),
        duration: segment.duration,
      }
      clearTimer(active)
      notify()
      scheduleNext(active)
    },

    clear: (utteranceId) => {
      if (!active) return
      if (utteranceId !== undefined && active.utteranceId !== utteranceId) return
      clearTimer(active)
      active = null
      notify()
    },

    reset: () => {
      if (!active) return
      clearTimer(active)
      active = null
      notify()
    },

    getSnapshot: () => (active ? snapshotOf(active) : null),

    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

/** The app-wide highlight timing store, shared by the controller and Markdown roots. */
export const speechHighlight = createSpeechHighlightDriver()
