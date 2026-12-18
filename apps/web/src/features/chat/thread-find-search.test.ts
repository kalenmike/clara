import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { buildTimeline } from '@/features/chat/timeline'
import { buildTranscriptSegments, findTranscriptMatches } from '@/features/chat/transcript-search'
import {
  appendHistoryPage,
  combineLiveAndBufferedMessages,
  emptyHistoryBuffer,
  planHistoryPromotion,
} from '@/features/chat/thread-history-backfill'

const verbosity = { activity: false, debug: false }

function user(id: string, created: number, text: string): ClaraThreadMessage {
  return { id, type: 'user', text, time: { created } }
}

function assistant(created: number, text: string): ClaraThreadMessage {
  return {
    id: `assistant-${created}`,
    type: 'assistant',
    agent: 'build',
    model: { id: 'model', providerID: 'provider', modelID: 'model' },
    content: [{ type: 'text', text }],
    time: { created },
  }
}

describe('thread find across buffered history', () => {
  it('finds a match in an older page without merging it and plans its promotion', () => {
    const live = [user('m3', 3, 'Newest prompt')]
    let buffer = emptyHistoryBuffer({ cursor: 'c1', generation: 2 })
    buffer = appendHistoryPage(buffer, {
      cursor: 'c1',
      messages: [user('m1', 1, 'Older prompt'), assistant(2, 'Older **needle** reply')],
      nextCursor: null,
    })

    const combined = combineLiveAndBufferedMessages(live, buffer)
    const timeline = buildTimeline(combined, { verbosity, streaming: false })
    const segments = buildTranscriptSegments(timeline, { verbosity })
    const matches = findTranscriptMatches(segments, 'needle')

    expect(matches).toHaveLength(1)
    expect(matches[0]).toMatchObject({
      messageID: 'assistant-2',
      reveal: { messageID: 'assistant-2', kind: 'message' },
    })

    const promotion = planHistoryPromotion({
      buffer,
      liveCursor: 'c1',
      targetID: 'assistant-2',
      liveMessages: live,
    })
    expect(promotion?.messages.map((message) => message.id)).toEqual(['m1', 'assistant-2'])
    expect(promotion?.nextCursor).toBeNull()
  })
})
