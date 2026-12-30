import { replaceEqualDeep } from '@tanstack/react-query'
import type { ClaraThreadMessage, ClaraThreadMessageAssistant } from '@clara/api-contract'
import { ChatStore } from '@clara/sdk'
import { describe, expect, it } from 'vitest'
import { Markdown } from '@/components/chat/markdown'
import { MessageItem } from '@/components/chat/message-item'
import { TimelineRow } from '@/components/chat/timeline-row'
import { ToolCard } from '@/components/chat/tool-card'
import { buildTimeline, type TimelineItem } from '@/features/chat/timeline'

const THREAD = 'ses_rows'
const OPTIONS = { verbosity: { activity: false, debug: false }, streaming: true }

function delta(store: ChatStore, messageID: string, text: string) {
  store.dispatch({
    id: 'evt',
    created: 1,
    type: 'thread.text.delta',
    data: { threadID: THREAD, assistantMessageID: messageID, ordinal: 0, delta: text },
  } as Parameters<ChatStore['dispatch']>[0])
}

function assistant(id: string, created: number, text: string): ClaraThreadMessageAssistant {
  return {
    id,
    type: 'assistant',
    time: { created, completed: created },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    tokens: { input: 10, output: 5, reasoning: 0, cache: { read: 0, write: 0 } },
    content: [{ type: 'text', text }],
  } as ClaraThreadMessageAssistant
}

/** What the chat page does on each store change: rebuild, then share. */
function rows(previous: TimelineItem[], messages: ClaraThreadMessage[]) {
  return replaceEqualDeep(previous, buildTimeline(messages, OPTIONS))
}

describe('transcript rows while a reply streams', () => {
  it('gives a new identity only to the row being written', () => {
    const store = new ChatStore((callback) => callback())
    store.hydrate(
      THREAD,
      [
        { id: 'm1', type: 'user', text: 'Hi', time: { created: 1 } },
        assistant('m2', 2, 'First reply'),
        { id: 'm3', type: 'user', text: 'More', time: { created: 3 } },
      ],
      null
    )
    delta(store, 'm4', 'Second')
    const before = rows([], store.getSnapshot(THREAD).messages)

    delta(store, 'm4', ' reply')
    const after = rows(before, store.getSnapshot(THREAD).messages)

    expect(after.map((row) => row.key)).toEqual(before.map((row) => row.key))
    expect(after[0]).toBe(before[0])
    expect(after[1]).toBe(before[1])
    expect(after[2]).toBe(before[2])
    expect(after[3]).not.toBe(before[3])
    expect(after[3]).toMatchObject({ message: { content: [{ text: 'Second reply' }] } })
  })

  it('keeps every row when nothing changed', () => {
    const messages = [assistant('m1', 1, 'Reply')]
    const before = rows([], messages)

    expect(rows(before, [...messages])).toBe(before)
  })
})

describe('transcript components', () => {
  it.each([
    ['TimelineRow', TimelineRow],
    ['MessageItem', MessageItem],
    ['Markdown', Markdown],
    ['ToolCard', ToolCard],
  ])('%s skips a render when its props are unchanged', (_name, component) => {
    expect((component as { $$typeof?: symbol }).$$typeof).toBe(Symbol.for('react.memo'))
  })
})
