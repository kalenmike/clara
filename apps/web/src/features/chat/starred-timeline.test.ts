import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessage } from '@clara/api-contract'
import {
  filterStarred,
  missingStars,
  oldestBufferedStar,
  starID,
  STARRED_VERBOSITY,
} from '@/features/chat/starred-timeline'
import { appendHistoryPage, emptyHistoryBuffer } from '@/features/chat/thread-history-backfill'
import { buildTimeline } from '@/features/chat/timeline'
import { buildTranscriptSegments, findTranscriptMatches } from '@/features/chat/transcript-search'

function user(id: string, created: number, text = 'needle'): ClaraThreadMessage {
  return { id, type: 'user', text, time: { created } }
}

/** One of each kind that the default detail level hides, plus a question answer. */
const messages = [
  user('prompt', 1),
  {
    id: 'reply',
    type: 'assistant',
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    time: { created: 2, completed: 3 },
    content: [
      { type: 'text', text: 'needle' },
      {
        type: 'tool',
        id: 'q1',
        name: 'question',
        time: { created: 2, completed: 3 },
        state: {
          status: 'completed',
          input: { questions: [{ question: 'Which one?' }] },
          content: [],
          metadata: { answers: [['This']] },
        },
      },
    ],
  },
  {
    id: 'tool-only',
    type: 'assistant',
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    time: { created: 4, completed: 5 },
    content: [{ type: 'reasoning', text: 'needle' }],
  },
  {
    id: 'shell',
    type: 'shell',
    shellID: 'shell',
    command: 'echo needle',
    status: 'exited',
    time: { created: 6 },
  },
  {
    id: 'model',
    type: 'model-switched',
    model: { id: 'model', providerID: 'provider' },
    time: { created: 7 },
  },
] as unknown as ClaraThreadMessage[]

const timeline = buildTimeline(messages, { verbosity: STARRED_VERBOSITY, streaming: false })

describe('starred timeline', () => {
  it('gives every kind of row its own star, with answers apart from their reply', () => {
    expect(timeline.map(starID)).toEqual([
      'prompt',
      'reply',
      'question:q1',
      'tool-only',
      'shell',
      'model',
    ])
  })

  it('never stars the typing dots', () => {
    const items = buildTimeline([user('prompt', 1)], {
      verbosity: { activity: false, debug: false },
      streaming: true,
    })
    expect(items.at(-1)?.type).toBe('hidden-activity')
    expect(starID(items.at(-1)!)).toBeNull()
  })

  it('searches starred rows only', () => {
    const starred = filterStarred(timeline, new Set(['tool-only', 'shell', 'question:q1']))
    const matches = findTranscriptMatches(
      buildTranscriptSegments(starred, { verbosity: STARRED_VERBOSITY }),
      'needle'
    )
    expect(matches.map((match) => match.messageID)).toEqual(['tool-only', 'shell'])
  })

  it('reports the stars that are not loaded', () => {
    const ids = new Set(['prompt', 'question:q1', 'older'])
    expect([...missingStars(messages, ids)]).toEqual(['older'])
  })

  it('targets the oldest buffered star, including a question answer', () => {
    let buffer = emptyHistoryBuffer({ cursor: 'c1', generation: 1 })
    buffer = appendHistoryPage(buffer, {
      cursor: 'c1',
      messages: [user('m2', 2)],
      nextCursor: 'c2',
    })
    buffer = appendHistoryPage(buffer, { cursor: 'c2', messages, nextCursor: null })

    expect(oldestBufferedStar(buffer, new Set(['m2', 'question:q1']))).toBe('reply')
    expect(oldestBufferedStar(buffer, new Set(['m2']))).toBe('m2')
    expect(oldestBufferedStar(buffer, new Set(['gone']))).toBeNull()
  })
})
