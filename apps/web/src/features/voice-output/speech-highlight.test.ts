import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SpeechWord } from './provider'
import {
  createSpeechHighlightDriver,
  startedSpeechWords,
  type SpeechHighlightSnapshot,
} from './speech-highlight'

function word(text: string, start: number, end: number): SpeechWord {
  return { text, start, end, startOffset: 0, endOffset: 1 }
}

describe('speech highlight timing', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function setup() {
    let now = 0
    const driver = createSpeechHighlightDriver(() => now)
    const updates: (SpeechHighlightSnapshot | null)[] = []
    driver.subscribe((snapshot) => updates.push(snapshot))
    return {
      driver,
      updates,
      advance: (ms: number) => {
        now += ms
        vi.advanceTimersByTime(ms)
      },
    }
  }

  it('starts pending and advances through words as the segment clock moves', () => {
    const { driver, updates, advance } = setup()
    driver.begin({ utteranceId: 'u1', messageId: 'm1' })
    expect(driver.getSnapshot()).toMatchObject({ messageId: 'm1', words: [], elapsed: 0 })

    driver.segment('u1', {
      start: 0,
      duration: 1,
      words: [word('Hello', 0, 0.4), word('world', 0.5, 1)],
    })
    expect(startedSpeechWords(driver.getSnapshot()!).map((w) => w.text)).toEqual(['Hello'])

    advance(500)
    expect(startedSpeechWords(driver.getSnapshot()!).map((w) => w.text)).toEqual(['Hello', 'world'])
    expect(updates.length).toBeGreaterThanOrEqual(3)
  })

  it('resyncs on each segment and resets elapsed to the segment start', () => {
    const { driver, advance } = setup()
    driver.begin({ utteranceId: 'u1', messageId: 'm1' })
    driver.segment('u1', {
      start: 0,
      duration: 0.5,
      words: [word('One', 0, 0.5)],
    })
    advance(200)
    driver.segment('u1', {
      start: 0.5,
      duration: 0.5,
      words: [word('Two', 0.5, 1)],
    })

    const snapshot = driver.getSnapshot()!
    expect(snapshot.elapsed).toBe(0.5)
    expect(startedSpeechWords(snapshot).map((w) => w.text)).toEqual(['One', 'Two'])
    advance(250)
    expect(driver.getSnapshot()!.elapsed).toBe(0.75)
  })

  it('catches up when a timer fires late and clamps at segment end', () => {
    const { driver, advance } = setup()
    driver.begin({ utteranceId: 'u1', messageId: 'm1' })
    driver.segment('u1', {
      start: 2,
      duration: 0.5,
      words: [word('Late', 2.2, 2.5)],
    })

    // The clock jumps past the segment before the timer fires.
    advance(2000)
    const snapshot = driver.getSnapshot()!
    expect(snapshot.elapsed).toBe(2.5)
    expect(startedSpeechWords(snapshot).map((w) => w.text)).toEqual(['Late'])
  })

  it('uses a supplied playback clock instead of segment arrival time', () => {
    const { driver, updates, advance } = setup()
    let position = 0
    driver.begin({ utteranceId: 'u1', messageId: 'm1', clock: () => position })
    driver.segment('u1', {
      start: 0,
      duration: 1,
      words: [word('Hello', 0, 0.4), word('world', 0.5, 1)],
    })
    expect(startedSpeechWords(driver.getSnapshot()!).map((w) => w.text)).toEqual(['Hello'])

    // Wall time has passed, but streamed audio has not played yet.
    advance(900)
    expect(driver.getSnapshot()!.elapsed).toBe(0)
    expect(startedSpeechWords(driver.getSnapshot()!).map((w) => w.text)).toEqual(['Hello'])
    expect(updates.length).toBeGreaterThanOrEqual(2)

    position = 0.5
    advance(10)
    expect(driver.getSnapshot()!.elapsed).toBe(0.5)
    expect(startedSpeechWords(driver.getSnapshot()!).map((w) => w.text)).toEqual(['Hello', 'world'])
  })

  it('does not advance a clocked snapshot during playback gaps', () => {
    const { driver } = setup()
    let position = 0.2
    driver.begin({ utteranceId: 'u1', messageId: 'm1', clock: () => position })
    driver.segment('u1', {
      start: 0,
      duration: 0.2,
      words: [word('One', 0, 0.2)],
    })
    expect(driver.getSnapshot()!.elapsed).toBe(0.2)
    driver.segment('u1', {
      start: 0.5,
      duration: 0.5,
      words: [word('Two', 0.5, 1)],
    })
    expect(driver.getSnapshot()!.elapsed).toBe(0.2)
    expect(startedSpeechWords(driver.getSnapshot()!).map((w) => w.text)).toEqual(['One'])
    position = 0.5
    expect(startedSpeechWords(driver.getSnapshot()!).map((w) => w.text)).toEqual(['One', 'Two'])
  })

  it('clears matching utterances only and ignores stale segments', () => {
    const { driver } = setup()
    driver.begin({ utteranceId: 'u1', messageId: 'm1' })
    driver.segment('u1', { start: 0, duration: 1, words: [word('Hi', 0, 1)] })

    driver.segment('other', { start: 0, duration: 1, words: [word('Stale', 0, 1)] })
    expect(driver.getSnapshot()!.words.map((w) => w.text)).toEqual(['Hi'])

    driver.clear('other')
    expect(driver.getSnapshot()).not.toBeNull()
    driver.clear('u1')
    expect(driver.getSnapshot()).toBeNull()
  })
})
