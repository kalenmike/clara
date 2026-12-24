import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ClaraEvent,
  ClaraThreadMessage,
  ClaraThreadMessageAssistant,
} from '@clara/api-contract'
import { chatStore } from '../src/chat/store.ts'

const THREAD = 'ses_status'

function event(type: string, data: Record<string, unknown>): ClaraEvent {
  return { id: 'evt', created: 1, type, data } as unknown as ClaraEvent
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) => {
    callback(0)
    return 0
  })
  chatStore.reset()
})

afterEach(() => {
  chatStore.reset()
  vi.unstubAllGlobals()
})

describe('chatStore status', () => {
  it('lets a later seed correct a stale busy status', () => {
    chatStore.seedStatus(THREAD, { type: 'busy' })
    chatStore.seedStatus(THREAD, { type: 'idle' })

    expect(chatStore.getSnapshot(THREAD).status).toEqual({ type: 'idle' })
  })

  it('keeps the seeded status when the active map agrees', () => {
    chatStore.seedStatus(THREAD, { type: 'idle' })
    const revision = chatStore.getSnapshot(THREAD).revision
    chatStore.seedStatus(THREAD, { type: 'idle' })

    expect(chatStore.getSnapshot(THREAD).revision).toBe(revision)
  })

  it('keeps a live retry detail while the run is still active', () => {
    chatStore.dispatch(
      event('thread.status', {
        threadID: THREAD,
        status: { type: 'retry', attempt: 2, message: 'rate limited', next: 1_000 },
      })
    )
    chatStore.seedStatus(THREAD, { type: 'busy' })

    expect(chatStore.getSnapshot(THREAD).status).toEqual({
      type: 'retry',
      attempt: 2,
      message: 'rate limited',
      next: 1_000,
    })
  })

  it('lets a live status event supersede the seed', () => {
    chatStore.seedStatus(THREAD, { type: 'busy' })
    chatStore.dispatch(event('thread.status', { threadID: THREAD, status: { type: 'idle' } }))

    expect(chatStore.getSnapshot(THREAD).status).toEqual({ type: 'idle' })
  })

  it('marks a thread busy when a step starts', () => {
    chatStore.seedStatus(THREAD, { type: 'idle' })
    chatStore.dispatch(
      event('thread.step.started', {
        threadID: THREAD,
        assistantMessageID: 'msg_1',
        agent: 'build',
        model: { id: 'model', providerID: 'provider' },
        started: 1,
      })
    )

    expect(chatStore.getSnapshot(THREAD).status).toEqual({ type: 'busy' })
  })

  it('returns to idle when the run ends', () => {
    chatStore.seedStatus(THREAD, { type: 'busy' })
    chatStore.dispatch(event('thread.idle', { threadID: THREAD }))

    expect(chatStore.getSnapshot(THREAD).status).toEqual({ type: 'idle' })
  })

  it('corrects a missed terminal event on the next active-thread fetch', () => {
    chatStore.dispatch(event('thread.status', { threadID: THREAD, status: { type: 'busy' } }))
    // The idle event never arrived; the poll reports the run as finished.
    chatStore.seedStatus(THREAD, { type: 'idle' })

    expect(chatStore.getSnapshot(THREAD).status).toEqual({ type: 'idle' })
  })
})

describe('chatStore reverts', () => {
  it('hides the boundary message and everything after it', () => {
    chatStore.hydrate(
      THREAD,
      [
        { id: 'm1', type: 'user', text: 'First', time: { created: 1 } },
        {
          id: 'm2',
          type: 'assistant',
          agent: 'build',
          model: { id: 'model', providerID: 'provider' },
          content: [],
          time: { created: 2 },
        },
        { id: 'm3', type: 'user', text: 'Second', time: { created: 3 } },
      ],
      null
    )

    chatStore.applyRevert(THREAD, 'm2')

    expect(chatStore.getSnapshot(THREAD).messages.map((message) => message.id)).toEqual(['m1'])
  })

  it('drops a just-sent prompt that has not reached the transcript', () => {
    chatStore.deliverUser(THREAD, {
      id: 'draft-1',
      threadID: THREAD,
      type: 'user',
      delivery: 'steer',
      payload: { text: 'Oops' },
      time: { created: 5 },
    })

    chatStore.applyRevert(THREAD, 'draft-1')

    expect(chatStore.getSnapshot(THREAD).sent).toEqual([])
  })

  it('leaves the snapshot alone when the boundary is not loaded', () => {
    chatStore.hydrate(
      THREAD,
      [{ id: 'm1', type: 'user', text: 'First', time: { created: 1 } }],
      null
    )
    const revision = chatStore.getSnapshot(THREAD).revision

    chatStore.applyRevert(THREAD, 'missing')

    expect(chatStore.getSnapshot(THREAD).revision).toBe(revision)
  })
})

describe('chatStore delivered prompts', () => {
  it('keeps a sent prompt until the transcript owns its ID', () => {
    chatStore.dispatch(
      event('thread.inbox.delivered', {
        threadID: THREAD,
        inboxID: 'draft-1',
        item: {
          id: 'draft-1',
          threadID: THREAD,
          type: 'user',
          delivery: 'steer',
          payload: { text: 'Hello' },
          time: { created: 1 },
        },
      })
    )

    expect(chatStore.getSnapshot(THREAD).sent).toMatchObject([
      { id: 'draft-1', type: 'user', text: 'Hello' },
    ])

    chatStore.hydrate(THREAD, [], null)
    expect(chatStore.getSnapshot(THREAD).sent).toHaveLength(1)

    chatStore.hydrate(
      THREAD,
      [{ id: 'draft-1', type: 'user', text: 'Hello', time: { created: 2 } }],
      null
    )
    expect(chatStore.getSnapshot(THREAD).sent).toHaveLength(0)
    expect(chatStore.getSnapshot(THREAD).messages).toMatchObject([
      { id: 'draft-1', type: 'user', text: 'Hello' },
    ])
  })

  it('drops a queued prompt when it is cancelled', () => {
    chatStore.deliverUser(THREAD, {
      id: 'draft-3',
      threadID: THREAD,
      type: 'user',
      delivery: 'queue',
      payload: { text: 'Later' },
      time: { created: 1 },
    })

    chatStore.dispatch(event('thread.inbox.cancelled', { threadID: THREAD, inboxID: 'draft-3' }))

    expect(chatStore.getSnapshot(THREAD).sent).toEqual([])
  })

  it('does not duplicate a delivered prompt', () => {
    const item = {
      id: 'draft-2',
      threadID: THREAD,
      type: 'user' as const,
      delivery: 'steer' as const,
      payload: { text: 'Again' },
      time: { created: 1 },
    }
    chatStore.deliverUser(THREAD, item)
    chatStore.deliverUser(THREAD, item)

    expect(chatStore.getSnapshot(THREAD).sent).toHaveLength(1)
  })
})

describe('chatStore live tool calls', () => {
  const step = (type: string, data: Record<string, unknown> = {}) =>
    chatStore.dispatch(event(type, { threadID: THREAD, assistantMessageID: 'msg_1', ...data }))
  const saved = (content: ClaraThreadMessageAssistant['content']): ClaraThreadMessage[] => [
    {
      id: 'msg_1',
      type: 'assistant',
      agent: 'build',
      model: { id: 'model', providerID: 'provider' },
      time: { created: 1, completed: 2 },
      content,
    },
  ]
  const toolNames = () =>
    chatStore
      .getSnapshot(THREAD)
      .messages.flatMap((message) => (message.type === 'assistant' ? message.content : []))
      .flatMap((part) => (part.type === 'tool' ? [part.name] : []))

  function startWrite() {
    step('thread.step.started', { agent: 'build', model: {}, started: 1 })
    step('thread.tool.input.started', { id: 'tool_1', name: 'Write' })
  }

  it('keeps a streaming call when a refetch returns an older transcript', () => {
    chatStore.hydrate(THREAD, [], null)
    startWrite()
    chatStore.hydrate(THREAD, saved([{ type: 'text', text: 'Writing it' }]), null)
    step('thread.tool.called', { id: 'tool_1', input: { file_path: 'a.ts' }, executed: true })

    expect(toolNames()).toEqual(['Write'])
  })

  it('keeps an unsaved live message when the first page arrives', () => {
    startWrite()
    chatStore.hydrate(THREAD, [], null)

    expect(toolNames()).toEqual(['Write'])
  })

  it('trusts the transcript once the run is idle', () => {
    chatStore.hydrate(THREAD, [], null)
    startWrite()
    step('thread.idle')
    chatStore.hydrate(THREAD, saved([{ type: 'text', text: 'Stopped' }]), null)

    expect(toolNames()).toEqual([])
  })

  it('names a call whose start it never saw', () => {
    step('thread.tool.called', { id: 'tool_1', name: 'Write', input: {}, executed: true })

    expect(toolNames()).toEqual(['Write'])
  })
})
