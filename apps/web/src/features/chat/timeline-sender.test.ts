import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessage } from '@clara/api-contract'
import type { TimelineItem } from './timeline'
import { timelineSender } from './timeline-sender'

function row(type: ClaraThreadMessage['type'], extra: object = {}): TimelineItem {
  const message = { id: 'msg_1', type, time: { created: 1 }, ...extra } as ClaraThreadMessage
  return { type: 'message', key: message.id, message }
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

describe('timelineSender', () => {
  it('separates the person from other user-role input', () => {
    expect(timelineSender(row('user'))).toBe('user')
    expect(timelineSender(event('user'))).toBe('user')
    expect(timelineSender(row('user', { metadata: { synthetic: true } }))).toBe('automation')
    expect(timelineSender(row('user', { origin: { kind: 'agent' } }))).toBe('agent')
    expect(timelineSender(row('user', { origin: { kind: 'harness' } }))).toBe('system')
  })

  it('groups live hidden work with replies', () => {
    const dots = { type: 'hidden-activity', key: 'hidden' } as TimelineItem
    expect(timelineSender(dots)).toBe('assistant')
    expect(timelineSender(row('assistant'))).toBe('assistant')
  })

  it('keeps shell commands apart and groups every notice', () => {
    expect(timelineSender(row('shell'))).toBe('shell')
    expect(timelineSender(event())).toBe('system')
    for (const type of ['synthetic', 'skill', 'model-switched', 'compaction'] as const) {
      expect(timelineSender(row(type))).toBe('system')
    }
  })
})
