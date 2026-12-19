import { describe, expect, it, vi } from 'vitest'
import type { ClaraClient } from '@clara/sdk'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { MESSAGE_PAGE_SIZE } from '@/features/chat/thread-history'
import {
  fetchRetainedRecordsPage,
  retainedRecordBody,
  retainedRecordCounts,
  retainedRecordRole,
} from './retained-records'

function user(id: string, text = id, created = 1): ClaraThreadMessage {
  return { id, type: 'user', text, time: { created } }
}

function assistant(id: string, text: string, created = 2): ClaraThreadMessage {
  return {
    id,
    type: 'assistant',
    time: { created, completed: created },
    agent: 'build',
    model: { id: 'model', providerID: 'provider' },
    content: [{ type: 'text', text }],
    finish: 'stop',
  }
}

function fakeListClient(
  handler: (
    input: {
      threadID: string
      limit?: number
      order?: 'asc' | 'desc'
      cursor?: string
      view?: 'current' | 'all'
    },
    options?: { signal?: AbortSignal }
  ) => Promise<{
    data: ClaraThreadMessage[]
    cursor: { previous?: string | null; next?: string | null }
    history?: { source: 'log'; status: 'pending' | 'ready' | 'incomplete' }
  }>
) {
  const list = vi.fn(handler)
  return {
    client: { message: { list } } as unknown as ClaraClient,
    list,
  }
}

describe('fetchRetainedRecordsPage', () => {
  it('requests every retained record explicitly with view all', async () => {
    const records = [user('m1'), assistant('m2', 'old')]
    const { client, list } = fakeListClient(async () => ({
      data: records,
      cursor: { next: null },
      history: { source: 'log', status: 'ready' },
    }))

    const page = await fetchRetainedRecordsPage(client, 'thread-1')

    expect(list).toHaveBeenCalledWith(
      {
        threadID: 'thread-1',
        order: 'asc',
        limit: MESSAGE_PAGE_SIZE,
        view: 'all',
      },
      undefined
    )
    expect(page).toEqual({
      messages: records,
      nextCursor: null,
      history: { source: 'log', status: 'ready' },
    })
  })

  it('continues paging from the explicit view cursor and passes abort signals', async () => {
    const full = Array.from({ length: MESSAGE_PAGE_SIZE }, (_, index) =>
      user(`m${index}`, `message ${index}`, index)
    )
    const controller = new AbortController()
    const { client, list } = fakeListClient(async () => ({
      data: full,
      cursor: { next: 'all-cursor-2' },
    }))

    const page = await fetchRetainedRecordsPage(
      client,
      'thread-1',
      'all-cursor-1',
      controller.signal
    )

    expect(list).toHaveBeenCalledWith(
      {
        threadID: 'thread-1',
        order: 'asc',
        limit: MESSAGE_PAGE_SIZE,
        cursor: 'all-cursor-1',
        view: 'all',
      },
      { signal: controller.signal }
    )
    expect(page.nextCursor).toBe('all-cursor-2')
  })

  it('drops a next cursor for a short page', async () => {
    const { client } = fakeListClient(async () => ({
      data: [user('m1')],
      cursor: { next: 'unexpected-cursor' },
    }))

    expect((await fetchRetainedRecordsPage(client, 'thread-1')).nextCursor).toBeNull()
  })
})

describe('retained record helpers', () => {
  it('counts superseded and current records without dropping duplicates', () => {
    const messages: ClaraThreadMessage[] = [
      user('m1'),
      { ...assistant('m2', 'old'), superseded: true },
      assistant('m2', 'new'),
    ]

    expect(retainedRecordCounts(messages)).toEqual({ total: 3, superseded: 1, current: 2 })
  })

  it('labels roles and renders each retained message body', () => {
    expect(retainedRecordRole(user('m1'))).toBe('You')
    expect(
      retainedRecordRole({
        ...user('m1', 'automation'),
        metadata: { synthetic: true },
      })
    ).toBe('Automation')
    expect(retainedRecordRole(assistant('m2', 'reply'))).toBe('Agent')
    expect(retainedRecordBody(assistant('m2', 'reply'))).toBe('reply')
    const assistantWithTool: ClaraThreadMessage = {
      id: 'm2',
      type: 'assistant',
      time: { created: 1, completed: 1 },
      agent: 'build',
      model: { id: 'model', providerID: 'provider' },
      content: [
        { type: 'text', text: 'thinking' },
        {
          type: 'tool',
          id: 'tool-1',
          name: 'bash',
          state: { status: 'completed', input: {}, content: [{ type: 'text', text: '' }] },
          time: { created: 1 },
        },
      ],
    }
    expect(retainedRecordBody(assistantWithTool)).toBe('thinking\nTool: bash')
  })
})
