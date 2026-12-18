import { describe, expect, it, vi } from 'vitest'
import type { ClaraClient } from '@clara/sdk'
import type { ClaraThreadMessage } from '@clara/api-contract'
import {
  MESSAGE_PAGE_SIZE,
  dedupeHistoryMessages,
  fetchOlderHistoryPage,
  mergeHistoryMessages,
} from './thread-history'

function message(id: string, created: number): ClaraThreadMessage {
  return { id, type: 'user', text: id, time: { created } }
}

function fakeListClient(
  handler: (
    input: {
      threadID: string
      limit?: number
      order?: 'asc' | 'desc'
      cursor?: string
    },
    options?: { signal?: AbortSignal }
  ) => Promise<{
    data: ClaraThreadMessage[]
    cursor: { previous?: string | null; next?: string | null }
  }>
) {
  const list = vi.fn(handler)
  return {
    client: { message: { list } } as unknown as ClaraClient,
    list,
  }
}

describe('fetchOlderHistoryPage', () => {
  it('requests one page at the cursor with the max page size and reverses it oldest-first', async () => {
    const { client, list } = fakeListClient(async () => ({
      data: [message('m3', 3), message('m2', 2), message('m1', 1)],
      cursor: { next: 'cursor-2' },
    }))

    const page = await fetchOlderHistoryPage(client, 'thread-1', 'cursor-1')

    expect(list).toHaveBeenCalledWith(
      { threadID: 'thread-1', cursor: 'cursor-1', limit: MESSAGE_PAGE_SIZE },
      undefined
    )
    expect(page).toEqual({
      messages: [message('m1', 1), message('m2', 2), message('m3', 3)],
      nextCursor: null,
    })
  })

  it('keeps the next cursor only for a full page', async () => {
    const full = Array.from({ length: MESSAGE_PAGE_SIZE }, (_, index) =>
      message(`m${index}`, index)
    )
    const { client } = fakeListClient(async () => ({
      data: full,
      cursor: { next: 'cursor-2' },
    }))

    const page = await fetchOlderHistoryPage(client, 'thread-1', 'cursor-1')

    expect(page.messages).toHaveLength(MESSAGE_PAGE_SIZE)
    expect(page.messages[0]?.id).toBe(`m${MESSAGE_PAGE_SIZE - 1}`)
    expect(page.nextCursor).toBe('cursor-2')
  })

  it('drops a next cursor when the server returns a short page', async () => {
    const { client } = fakeListClient(async () => ({
      data: [message('m1', 1)],
      cursor: { next: 'cursor-unexpected' },
    }))

    const page = await fetchOlderHistoryPage(client, 'thread-1', 'cursor-1')

    expect(page.nextCursor).toBeNull()
  })

  it('passes the abort signal through request options', async () => {
    const controller = new AbortController()
    const { client, list } = fakeListClient(async () => ({
      data: [],
      cursor: {},
    }))

    await fetchOlderHistoryPage(client, 'thread-1', 'cursor-1', controller.signal)

    expect(list).toHaveBeenCalledWith(
      { threadID: 'thread-1', cursor: 'cursor-1', limit: MESSAGE_PAGE_SIZE },
      { signal: controller.signal }
    )
  })
})

describe('history message merge helpers', () => {
  it('merges by ID in chronological order with incoming values winning', () => {
    const live = [message('m2', 2), { ...message('m1', 1), text: 'old copy' }]
    const incoming = [message('m1', 1), message('m3', 3)]

    const merged = mergeHistoryMessages(live, incoming)

    expect(merged.map((item) => item.id)).toEqual(['m1', 'm2', 'm3'])
    expect(merged[0]).toMatchObject({ id: 'm1', text: 'm1' })
    expect(live).toHaveLength(2)
    expect(live[1]).toMatchObject({ text: 'old copy' })
  })

  it('deduplicates a single list and returns a fresh array', () => {
    const source = [message('m2', 2), message('m2', 2), message('m1', 1)]

    const deduped = dedupeHistoryMessages(source)

    expect(deduped.map((item) => item.id)).toEqual(['m1', 'm2'])
    expect(deduped).not.toBe(source)
    expect(source).toHaveLength(3)
  })
})
