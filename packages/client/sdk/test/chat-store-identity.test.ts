import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClaraEvent, ClaraThreadMessageAssistant } from '@clara/api-contract'
import { chatStore } from '../src/chat/store.ts'

const THREAD = 'ses_identity'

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

describe('chatStore snapshot identity', () => {
  const step = (id: string) =>
    event('thread.step.started', {
      threadID: THREAD,
      assistantMessageID: id,
      agent: 'build',
      model: { id: 'model', providerID: 'provider' },
      started: 1,
    })
  const delta = (id: string, ordinal: number, text: string) =>
    event('thread.text.delta', {
      threadID: THREAD,
      assistantMessageID: id,
      ordinal,
      delta: text,
    })
  const assistant = (id: string) =>
    chatStore.getSnapshot(THREAD).messages.find((message) => message.id === id) as
      ClaraThreadMessageAssistant | undefined

  it('keeps every message a streamed token does not touch', () => {
    chatStore.hydrate(THREAD, [{ id: 'm0', type: 'user', text: 'Hi', time: { created: 0 } }], null)
    chatStore.dispatch(step('m1'))
    chatStore.dispatch(delta('m1', 0, 'One'))
    chatStore.dispatch(step('m2'))
    chatStore.dispatch(delta('m2', 0, 'Two'))
    const before = chatStore.getSnapshot(THREAD)

    chatStore.dispatch(delta('m2', 0, ' more'))
    const after = chatStore.getSnapshot(THREAD)

    expect(after.messages).not.toBe(before.messages)
    expect(after.messages[0]).toBe(before.messages[0])
    expect(after.messages[1]).toBe(before.messages[1])
    expect(after.messages[2]).not.toBe(before.messages[2])
  })

  it('leaves the previous snapshot unchanged while text streams', () => {
    chatStore.dispatch(step('m1'))
    chatStore.dispatch(delta('m1', 0, 'One'))
    const before = assistant('m1')!
    const part = before.content[0]

    chatStore.dispatch(delta('m1', 0, ' two'))

    expect(part).toEqual({ type: 'text', text: 'One' })
    expect(before.content).toEqual([{ type: 'text', text: 'One' }])
    expect(assistant('m1')!.content[0]).toEqual({ type: 'text', text: 'One two' })
    expect(assistant('m1')!.content[0]).not.toBe(part)
  })

  it('keeps the parts beside the one that changed', () => {
    chatStore.dispatch(step('m1'))
    chatStore.dispatch(delta('m1', 0, 'One'))
    chatStore.dispatch(delta('m1', 1, 'Two'))
    const first = assistant('m1')!.content[0]

    chatStore.dispatch(delta('m1', 1, ' more'))

    expect(assistant('m1')!.content[0]).toBe(first)
  })

  it('leaves the previous snapshot unchanged while a tool call runs', () => {
    const tool = (type: string, data: Record<string, unknown>) =>
      event(type, { threadID: THREAD, assistantMessageID: 'm1', id: 'call_1', ...data })
    chatStore.dispatch(step('m1'))
    chatStore.dispatch(tool('thread.tool.input.started', { name: 'bash' }))
    chatStore.dispatch(tool('thread.tool.input.delta', { delta: '{"a"' }))
    const streaming = assistant('m1')!.content[0]

    chatStore.dispatch(tool('thread.tool.input.delta', { delta: ':1}' }))
    expect(streaming).toMatchObject({ state: { status: 'streaming', input: '{"a"' } })

    chatStore.dispatch(tool('thread.tool.input.ended', { text: '{"a":1}' }))
    const running = assistant('m1')!.content[0]
    chatStore.dispatch(tool('thread.tool.progress', { metadata: { step: 1 } }))
    expect(running).toMatchObject({ state: { status: 'running', metadata: {} } })

    const progressed = assistant('m1')!.content[0]
    chatStore.dispatch(
      tool('thread.tool.success', { content: [{ type: 'text', text: 'ok' }], executed: true })
    )
    expect(progressed).toMatchObject({ state: { status: 'running', metadata: { step: 1 } } })
    expect(progressed).not.toHaveProperty('executed')
    expect(assistant('m1')!.content[0]).toMatchObject({
      executed: true,
      state: { status: 'completed', input: { a: 1 } },
    })
  })

  it('does not notify when an event changes nothing', () => {
    chatStore.dispatch(step('m1'))
    chatStore.dispatch(delta('m1', 0, 'One'))
    const before = chatStore.getSnapshot(THREAD)
    const listener = vi.fn()
    const unsubscribe = chatStore.subscribe(THREAD, listener)

    chatStore.dispatch(
      event('thread.tool.progress', {
        threadID: THREAD,
        assistantMessageID: 'm1',
        id: 'missing',
        metadata: {},
      })
    )
    unsubscribe()

    expect(chatStore.getSnapshot(THREAD)).toBe(before)
    expect(listener).not.toHaveBeenCalled()
  })
})
