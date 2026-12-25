import { describe, expect, it } from 'vitest'
import type {
  ClaraEvent,
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
} from '@clara/api-contract'
import {
  autoSpeakEventMessage,
  autoSpeakEventResult,
  autoSpeakSettleResult,
  baselineAutoSpeak,
  createAutoSpeakState,
  isAutoSpeakSeen,
  isAutoSpeakSettleEvent,
  markAutoSpeakSeen,
  speakableAssistantText,
  syncAutoSpeak,
} from './auto-speak'

function assistant(
  id: string,
  content: ClaraThreadMessageAssistant['content'],
  completed?: number
): ClaraThreadMessageAssistant {
  return {
    id,
    type: 'assistant',
    time: { created: 1, ...(completed !== undefined ? { completed } : {}) },
    agent: 'build',
    model: { id: 'm', providerID: 'p', modelID: 'm' },
    content,
  }
}

function text(id: string, value: string, completed?: number): ClaraThreadMessageAssistant {
  return assistant(id, [{ type: 'text', text: value }], completed)
}

function user(id: string, value: string): ClaraThreadMessage {
  return { id, type: 'user', time: { created: 1 }, text: value }
}

describe('auto-speak decisions', () => {
  it('skips existing finalized history on first view', () => {
    const initial = createAutoSpeakState()
    const first = syncAutoSpeak(initial, {
      threadID: 't1',
      messages: [text('a1', 'old reply', 10)],
      speak: true,
    })

    expect(first.message).toBeUndefined()
    expect(first.stop).toBe(false)
    expect(isAutoSpeakSeen(first.state, 't1', 'a1')).toBe(true)
  })

  it('speaks a finalized reply once and ignores partial updates', () => {
    let state = createAutoSpeakState()
    state = syncAutoSpeak(state, { threadID: 't1', messages: [], speak: true }).state

    const streaming = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'partial')],
      speak: true,
    })
    expect(streaming.message).toBeUndefined()
    expect(isAutoSpeakSeen(streaming.state, 't1', 'a1')).toBe(false)
    state = streaming.state

    const replaced = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'partial more')],
      speak: true,
    })
    expect(replaced.message).toBeUndefined()
    state = replaced.state

    const finalized = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'partial more complete', 20)],
      speak: true,
    })
    expect(finalized.message).toEqual({
      threadID: 't1',
      messageID: 'a1',
      text: 'partial more complete',
    })
    state = finalized.state

    const again = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'partial more complete', 20)],
      speak: true,
    })
    expect(again.message).toBeUndefined()
  })

  it('speaks only the newest when several replies finalize together', () => {
    let state = createAutoSpeakState()
    state = syncAutoSpeak(state, { threadID: 't1', messages: [], speak: true }).state
    const result = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'first', 10), text('a2', 'second', 20)],
      speak: true,
    })
    expect(result.message?.messageID).toBe('a2')
    expect(isAutoSpeakSeen(result.state, 't1', 'a1')).toBe(true)
  })

  it('skips history on a thread switch and stops the previous speech', () => {
    let state = createAutoSpeakState()
    state = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'history', 10)],
      speak: true,
    }).state
    const live = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'history', 10), text('a2', 'new', 20)],
      speak: true,
    })
    expect(live.message?.messageID).toBe('a2')
    state = live.state

    const switched = syncAutoSpeak(state, {
      threadID: 't2',
      messages: [text('b1', 'other history', 5)],
      speak: true,
    })
    expect(switched.stop).toBe(true)
    expect(switched.message).toBeUndefined()
    expect(isAutoSpeakSeen(switched.state, 't2', 'b1')).toBe(true)
    state = switched.state

    const newInT2 = syncAutoSpeak(state, {
      threadID: 't2',
      messages: [text('b1', 'other history', 5), text('b2', 'fresh', 30)],
      speak: true,
    })
    expect(newInT2.message?.messageID).toBe('b2')

    const back = syncAutoSpeak(newInT2.state, {
      threadID: 't1',
      messages: [text('a1', 'history', 10), text('a2', 'new', 20), text('a3', 'away', 40)],
      speak: true,
    })
    expect(back.stop).toBe(true)
    expect(back.message).toBeUndefined()
  })

  it('ignores user, system, tool-only, and empty replies', () => {
    let state = createAutoSpeakState()
    state = syncAutoSpeak(state, { threadID: 't1', messages: [], speak: true }).state
    const result = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [
        user('u1', 'hello'),
        { id: 's1', type: 'system', time: { created: 1 }, text: 'system note' },
        assistant(
          'a1',
          [
            {
              id: 'call-1',
              type: 'tool',
              name: 'read',
              state: {
                status: 'completed',
                input: {},
                content: [{ type: 'text', text: 'ok' }],
              },
              time: { created: 1 },
            },
          ],
          10
        ),
        assistant('a2', [{ type: 'reasoning', text: 'thinking' }], 20),
        text('a3', '   ', 30),
      ],
      speak: true,
    })

    expect(result.message).toBeUndefined()
    expect(speakableAssistantText(user('u1', 'hello'))).toBeNull()
    expect(isAutoSpeakSeen(result.state, 't1', 'a1')).toBe(true)
    expect(isAutoSpeakSeen(result.state, 't1', 'a3')).toBe(true)
  })

  it('marks replies seen while disabled so enabling later does not read old replies', () => {
    let state = createAutoSpeakState()
    state = syncAutoSpeak(state, { threadID: 't1', messages: [], speak: true }).state
    const disabled = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'finished while off', 10)],
      speak: false,
    })
    expect(disabled.message).toBeUndefined()
    state = disabled.state

    const enabled = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'finished while off', 10)],
      speak: true,
    })
    expect(enabled.message).toBeUndefined()
  })

  it('does not speak messages from a refetch baseline or manually seen messages', () => {
    let state = createAutoSpeakState()
    state = syncAutoSpeak(state, { threadID: 't1', messages: [], speak: true }).state
    state = baselineAutoSpeak(state, 't1', [text('a1', 'from refetch', 10)])
    const afterRefetch = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'from refetch', 10)],
      speak: true,
    })
    expect(afterRefetch.message).toBeUndefined()

    state = markAutoSpeakSeen(afterRefetch.state, 't1', 'a2')
    const manual = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'from refetch', 10), text('a2', 'played manually', 20)],
      speak: true,
    })
    expect(manual.message).toBeUndefined()
  })

  it('reads all assistant text parts and ignores non-text parts', () => {
    const message = assistant(
      'a1',
      [
        { type: 'text', text: 'first' },
        { type: 'reasoning', text: 'hidden' },
        { type: 'text', text: 'second' },
      ],
      10
    )
    expect(speakableAssistantText(message)).toBe('first\nsecond')
  })
})

describe('live completion events', () => {
  const event = (
    type: 'thread.step.ended' | 'thread.step.failed' | 'thread.idle',
    threadID: string
  ) =>
    ({
      id: 'e1',
      created: 1,
      type,
      data: { threadID, assistantMessageID: 'a1' },
    }) as unknown as ClaraEvent

  it('identifies the finalized assistant message in the open thread', () => {
    expect(autoSpeakEventMessage(event('thread.step.ended', 't1'), 't1')).toBe('a1')
    expect(autoSpeakEventMessage(event('thread.step.failed', 't1'), 't1')).toBe('a1')
  })

  it('ignores other threads, non-completion events, and no open thread', () => {
    expect(autoSpeakEventMessage(event('thread.step.ended', 't2'), 't1')).toBeUndefined()
    expect(autoSpeakEventMessage(event('thread.idle', 't1'), 't1')).toBeUndefined()
    expect(autoSpeakEventMessage(event('thread.step.ended', 't1'), null)).toBeUndefined()
  })

  it('speaks the finalized reply once from the live event', () => {
    const state = createAutoSpeakState()
    const messages = [text('a1', 'finished live', 20)]
    const result = autoSpeakEventResult(state, event('thread.step.ended', 't1'), 't1', messages)

    expect(result.message).toEqual({
      threadID: 't1',
      messageID: 'a1',
      text: 'finished live',
    })
    const again = autoSpeakEventResult(
      result.state,
      event('thread.step.ended', 't1'),
      't1',
      messages
    )
    expect(again.message).toBeUndefined()
  })

  it('leaves a live completion without text unseen for the rendered fallback', () => {
    const state = createAutoSpeakState()
    const missing = autoSpeakEventResult(state, event('thread.step.ended', 't1'), 't1', [])
    expect(missing.message).toBeUndefined()
    expect(missing.state).toBe(state)

    const noText = autoSpeakEventResult(state, event('thread.step.ended', 't1'), 't1', [
      assistant('a1', [], 20),
    ])
    expect(noText.message).toBeUndefined()
    expect(noText.state).toBe(state)
  })
})

describe('settled turns', () => {
  const event = (
    type: 'thread.idle' | 'thread.execution.succeeded' | 'thread.step.ended',
    threadID: string
  ) =>
    ({
      id: 'e1',
      created: 1,
      type,
      data: { threadID, assistantMessageID: 'a1' },
    }) as unknown as ClaraEvent

  it('matches terminal turn events for the open thread', () => {
    expect(isAutoSpeakSettleEvent(event('thread.idle', 't1'), 't1')).toBe(true)
    expect(isAutoSpeakSettleEvent(event('thread.execution.succeeded', 't1'), 't1')).toBe(true)
    expect(isAutoSpeakSettleEvent(event('thread.step.ended', 't1'), 't1')).toBe(false)
    expect(isAutoSpeakSettleEvent(event('thread.idle', 't2'), 't1')).toBe(false)
    expect(isAutoSpeakSettleEvent(event('thread.idle', 't1'), null)).toBe(false)
  })

  it('speaks the newest reply even without a completed flag', () => {
    const result = autoSpeakSettleResult(createAutoSpeakState(), 't1', [
      user('u1', 'hello'),
      text('a1', 'first part'),
      text('a2', 'final reply'),
    ])
    expect(result.message).toEqual({
      threadID: 't1',
      messageID: 'a2',
      text: 'final reply',
    })
    expect(isAutoSpeakSeen(result.state, 't1', 'a1')).toBe(true)
    expect(isAutoSpeakSeen(result.state, 't1', 'a2')).toBe(true)

    const again = autoSpeakSettleResult(result.state, 't1', [
      text('a1', 'first part'),
      text('a3', 'already seen or next reply'),
    ])
    expect(again.message?.messageID).toBe('a3')
  })

  it('leaves an empty settled turn unseen until its text arrives', () => {
    let state = syncAutoSpeak(createAutoSpeakState(), {
      threadID: 't1',
      messages: [],
      speak: true,
    }).state
    const empty = autoSpeakSettleResult(state, 't1', [assistant('a1', [], 20)])
    expect(empty.message).toBeUndefined()
    expect(empty.state).toBe(state)
    expect(isAutoSpeakSeen(empty.state, 't1', 'a1')).toBe(false)
    state = empty.state

    const hydrated = syncAutoSpeak(state, {
      threadID: 't1',
      messages: [text('a1', 'text from history', 20)],
      speak: true,
    })
    expect(hydrated.message?.messageID).toBe('a1')
  })

  it('does not repeat a reply already spoken on step completion', () => {
    const spoken = autoSpeakEventResult(
      createAutoSpeakState(),
      event('thread.step.ended', 't1'),
      't1',
      [text('a1', 'finished live', 20)]
    )
    const settled = autoSpeakSettleResult(spoken.state, 't1', [text('a1', 'finished live', 20)])
    expect(settled.message).toBeUndefined()
  })
})

describe('manual speech marking', () => {
  it('marks a message seen idempotently', () => {
    const once = markAutoSpeakSeen(createAutoSpeakState(), 't1', 'a1')
    const twice = markAutoSpeakSeen(once, 't1', 'a1')
    expect(twice).toBe(once)
    expect(isAutoSpeakSeen(twice, 't1', 'a1')).toBe(true)
  })

  it('does not share state between threads', () => {
    const state = markAutoSpeakSeen(createAutoSpeakState(), 't1', 'a1')
    expect(isAutoSpeakSeen(state, 't2', 'a1')).toBe(false)
  })
})
