import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { isSyntheticMessage, timelineSender } from './message-attribution'
import type { TimelineItem } from './timeline'

function user(metadata?: ClaraThreadMessage['metadata']): ClaraThreadMessage {
  return {
    id: 'msg_1',
    type: 'user',
    time: { created: 1 },
    text: 'handoff',
    metadata,
  } as ClaraThreadMessage
}

describe('isSyntheticMessage', () => {
  it('reads the synthetic marker from a user message', () => {
    expect(isSyntheticMessage(user())).toBe(false)
    expect(isSyntheticMessage(user({ synthetic: 'true' }))).toBe(false)
    expect(isSyntheticMessage(user({ synthetic: true }))).toBe(true)
  })

  it('ignores non-user messages', () => {
    expect(
      isSyntheticMessage({
        id: 'msg_2',
        type: 'assistant',
        time: { created: 1 },
        metadata: { synthetic: true },
        agent: 'build',
        model: { id: 'model', providerID: 'provider' },
        content: [],
      } as ClaraThreadMessage)
    ).toBe(false)
  })
})

describe('timelineSender', () => {
  function row(message: ClaraThreadMessage): TimelineItem {
    return { type: 'message', key: message.id, message }
  }

  function ofType(type: ClaraThreadMessage['type']): TimelineItem {
    return row({ id: `msg_${type}`, type, time: { created: 1 } } as ClaraThreadMessage)
  }

  function event(actor?: 'user'): TimelineItem {
    return {
      type: 'event',
      key: 'event',
      event: {
        id: 'event',
        kind: actor ? 'question-answer' : 'location-switched',
        title: 'Event',
        message: 'Event',
        actor,
        time: 1,
      },
    }
  }

  it('separates the person from automation', () => {
    expect(timelineSender(row(user()))).toBe('user')
    expect(timelineSender(event('user'))).toBe('user')
    expect(timelineSender(row(user({ synthetic: true })))).toBe('automation')
  })

  it('groups live hidden work with replies', () => {
    const dots = { type: 'hidden-activity', key: 'hidden' } as TimelineItem
    expect(timelineSender(dots)).toBe('assistant')
    expect(timelineSender(ofType('assistant'))).toBe('assistant')
  })

  it('keeps shell commands apart and groups every notice', () => {
    expect(timelineSender(ofType('shell'))).toBe('shell')
    expect(timelineSender(event())).toBe('system')
    for (const type of ['synthetic', 'skill', 'model-switched', 'compaction'] as const) {
      expect(timelineSender(ofType(type))).toBe('system')
    }
  })
})
