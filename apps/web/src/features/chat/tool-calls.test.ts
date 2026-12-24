import { describe, expect, it } from 'vitest'
import type { ClaraThreadMessage } from '@clara/api-contract'
import type { TimelineItem } from '@/features/chat/timeline'
import { applyBackgroundWork, buildToolCalls, toolCallRowIndex } from '@/features/chat/tool-calls'

function assistant(id: string, content: unknown[]) {
  return { id, type: 'assistant', content, time: { created: 1 } } as unknown as ClaraThreadMessage
}

function tool(id: string, name: string, input: Record<string, unknown>) {
  return {
    type: 'tool',
    id,
    name,
    state: { status: 'completed', input, content: [] },
    time: { created: 1, completed: 2 },
  }
}

const user = { id: 'u1', type: 'user', text: 'hello', time: { created: 1 } } as ClaraThreadMessage

describe('buildToolCalls', () => {
  it('lists only commands and tool calls', () => {
    const { calls } = buildToolCalls([
      user,
      assistant('a1', [
        { type: 'text', text: 'Working on it' },
        tool('t1', 'bash', { command: 'pnpm test', description: 'Run tests' }),
        tool('t2', 'read', { path: 'src/app.ts' }),
      ]),
      {
        id: 's1',
        type: 'shell',
        command: 'ls',
        status: 'exited',
        exit: 1,
        time: { created: 3, completed: 4 },
      } as unknown as ClaraThreadMessage,
    ])

    expect(calls).toMatchObject([
      { messageID: 'a1', toolID: 't1', label: 'pnpm test', description: 'Run tests' },
      { messageID: 'a1', toolID: 't2', label: 'read src/app.ts', status: 'completed' },
      { messageID: 's1', label: 'ls', status: 'error', exit: 1 },
    ])
    expect(calls.map((call) => call.toolName)).toEqual([undefined, 'read', undefined])
  })

  it('does not repeat a description that is already the label', () => {
    const { calls } = buildToolCalls([
      assistant('a1', [tool('t1', 'task', { description: 'Explore the repo' })]),
    ])

    expect(calls[0]).toMatchObject({ label: 'task Explore the repo', description: undefined })
  })

  it('names a call whose input is still streaming', () => {
    const { calls } = buildToolCalls([
      assistant('a1', [
        { ...tool('t1', 'bash', {}), state: { status: 'streaming', input: '{"com' } },
      ]),
    ])

    expect(calls[0]).toMatchObject({ label: 'bash', status: 'preparing' })
  })
})

describe('applyBackgroundWork', () => {
  const failed = {
    ...tool('t2', 'bash', { command: 'false' }),
    state: { status: 'error', input: {}, error: { message: 'failed' } },
  }
  const { calls } = buildToolCalls([
    assistant('a1', [tool('t1', 'bash', { command: 'pnpm dev' }), failed]),
  ])

  it('keeps a returned call running while its background work runs', () => {
    const [call] = applyBackgroundWork(calls, new Set(['t1']))

    expect(call).toMatchObject({ status: 'running', background: true, completed: undefined })
  })

  it('leaves failed calls and calls without background work alone', () => {
    expect(applyBackgroundWork(calls, new Set(['t2', 'other']))).toEqual(calls)
    expect(applyBackgroundWork(calls, new Set())).toBe(calls)
  })
})

describe('toolCallRowIndex', () => {
  const items = [
    { type: 'message', key: 'message:u1', message: user },
    { type: 'message', key: 'message:a1', message: assistant('a1', []) },
    { type: 'event', key: 'event:question:q1' },
  ] as TimelineItem[]

  it('finds the message that holds the call', () => {
    expect(toolCallRowIndex(items, { messageID: 'a1', toolID: 't1' })).toBe(1)
  })

  it('prefers the answer row of a question', () => {
    expect(toolCallRowIndex(items, { messageID: 'a1', toolID: 'q1' })).toBe(2)
  })

  it('reports a call without a row', () => {
    expect(toolCallRowIndex(items, { messageID: 'missing' })).toBe(-1)
  })
})
