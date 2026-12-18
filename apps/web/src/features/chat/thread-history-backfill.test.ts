import { describe, expect, it, vi } from 'vitest'
import type { ClaraThreadMessage } from '@clara/api-contract'
import type { HistoryPage } from './thread-history'
import {
  appendHistoryPage,
  areHistoryPagesContinuous,
  bufferedMessages,
  combineLiveAndBufferedMessages,
  drainThreadHistory,
  emptyHistoryBuffer,
  isHistoryBufferContinuous,
  isTargetLive,
  planHistoryPromotion,
  type HistoryBuffer,
  type HistoryPageRecord,
  type ThreadHistoryDrainOptions,
} from './thread-history-backfill'

function message(id: string, created: number, text = id): ClaraThreadMessage {
  return { id, type: 'user', text, time: { created } }
}

function page(messages: ClaraThreadMessage[], nextCursor: string | null): HistoryPage {
  return { messages, nextCursor }
}

function record(
  cursor: string,
  messages: ClaraThreadMessage[],
  nextCursor: string | null
): HistoryPageRecord {
  return { cursor, messages, nextCursor }
}

function drainOptions(
  overrides: Partial<ThreadHistoryDrainOptions> & Pick<ThreadHistoryDrainOptions, 'fetchPage'>
): ThreadHistoryDrainOptions {
  return {
    start: { cursor: 'c1', generation: 1 },
    getGeneration: () => 1,
    ...overrides,
  }
}

describe('drainThreadHistory', () => {
  it('walks every page from the cursor until exhausted, emitting each page', async () => {
    const hidden: ClaraThreadMessage = {
      id: 'hidden',
      type: 'system',
      text: 'hidden step',
      time: { created: 25 },
    }
    const fetcher = vi.fn(async (cursor: string) => {
      if (cursor === 'c1') return page([message('m3', 3), message('m4', 4)], 'c2')
      if (cursor === 'c2') return page([message('m2', 2), hidden], 'c3')
      if (cursor === 'c3') return page([message('m1', 1)], null)
      throw new Error(`unexpected cursor ${cursor}`)
    })
    const emitted: Array<{ cursor: string; pages: number }> = []

    const result = await drainThreadHistory(
      drainOptions({
        fetchPage: fetcher,
        onPage: (emittedPage, buffer) => {
          emitted.push({ cursor: emittedPage.cursor, pages: buffer.pages.length })
        },
      })
    )

    expect(result.status).toBe('exhausted')
    expect(result.error).toBeNull()
    expect(fetcher.mock.calls.map(([cursor]) => cursor)).toEqual(['c1', 'c2', 'c3'])
    expect(result.buffer.pages.map((item) => item.cursor)).toEqual(['c1', 'c2', 'c3'])
    expect(result.buffer.pages.map((item) => item.nextCursor)).toEqual(['c2', 'c3', null])
    expect(result.buffer.nextCursor).toBeNull()
    expect(emitted).toEqual([
      { cursor: 'c1', pages: 1 },
      { cursor: 'c2', pages: 2 },
      { cursor: 'c3', pages: 3 },
    ])
    expect(result.buffer.pages[1]?.messages.map((item) => item.id)).toEqual(['m2', 'hidden'])
  })

  it('stops as stopped and keeps earlier pages when the signal aborts mid-flight', async () => {
    const controller = new AbortController()
    const fetcher = vi.fn(async (cursor: string, signal?: AbortSignal) => {
      if (cursor === 'c1') return page([message('m2', 2)], 'c2')
      controller.abort()
      if (signal?.aborted) throw new DOMException('aborted', 'AbortError')
      return page([message('m1', 1)], null)
    })
    const onPage = vi.fn()

    const result = await drainThreadHistory(
      drainOptions({ fetchPage: fetcher, signal: controller.signal, onPage })
    )

    expect(result.status).toBe('stopped')
    expect(result.error).toBeNull()
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(result.buffer.pages).toHaveLength(1)
    expect(onPage).toHaveBeenCalledTimes(1)
  })

  it('stops through an injected cancellation check without fetching again', async () => {
    let cancelled = false
    const fetcher = vi.fn(async () => page([message('m2', 2)], 'c2'))

    const result = await drainThreadHistory(
      drainOptions({
        fetchPage: fetcher,
        isCancelled: () => cancelled,
        onPage: () => {
          cancelled = true
        },
      })
    )

    expect(result.status).toBe('stopped')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(result.buffer.pages).toHaveLength(1)
  })

  it('stops immediately when already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const fetcher = vi.fn(async () => page([], null))

    const result = await drainThreadHistory(
      drainOptions({ fetchPage: fetcher, signal: controller.signal })
    )

    expect(result.status).toBe('stopped')
    expect(fetcher).not.toHaveBeenCalled()
    expect(result.buffer.pages).toEqual([])
  })

  it('keeps earlier pages when a later fetch fails', async () => {
    const fetcher = vi.fn(async (cursor: string) => {
      if (cursor === 'c1') return page([message('m2', 2)], 'c2')
      throw new Error('network down')
    })

    const result = await drainThreadHistory(drainOptions({ fetchPage: fetcher }))

    expect(result.status).toBe('failed')
    expect(result.error).toBe('network down')
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(result.buffer.pages.map((item) => item.cursor)).toEqual(['c1'])
    expect(result.buffer.nextCursor).toBe('c2')
  })

  it('fails instead of looping when the server repeats the current cursor', async () => {
    const fetcher = vi.fn(async () => page([message('m2', 2)], 'c1'))
    const onPage = vi.fn()

    const result = await drainThreadHistory(drainOptions({ fetchPage: fetcher, onPage }))

    expect(result.status).toBe('failed')
    expect(result.error).toContain('repeated history cursor')
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(onPage).not.toHaveBeenCalled()
    expect(result.buffer.pages).toEqual([])
  })

  it('fails when the next cursor loops back to an earlier cursor', async () => {
    const fetcher = vi.fn(async (cursor: string) => {
      if (cursor === 'c1') return page([message('m3', 3)], 'c2')
      return page([message('m2', 2)], 'c1')
    })

    const result = await drainThreadHistory(drainOptions({ fetchPage: fetcher }))

    expect(result.status).toBe('failed')
    expect(result.error).toContain('repeated history cursor')
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(result.buffer.pages.map((item) => item.cursor)).toEqual(['c1'])
  })

  it('discards a late page and stops as stale when the generation changes mid-flight', async () => {
    let generation = 1
    let resolveSecond: ((value: HistoryPage) => void) | undefined
    const second = new Promise<HistoryPage>((resolve) => {
      resolveSecond = resolve
    })
    const fetcher = vi.fn(async (cursor: string) => {
      if (cursor === 'c1') return page([message('m2', 2)], 'c2')
      return second
    })
    const onPage = vi.fn()

    const pending = drainThreadHistory(
      drainOptions({
        fetchPage: fetcher,
        getGeneration: () => generation,
        onPage,
      })
    )
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2))
    generation = 2
    resolveSecond?.(page([message('m1', 1)], null))

    const result = await pending

    expect(result.status).toBe('stale')
    expect(result.error).toBe('stale history generation')
    expect(result.buffer.pages.map((item) => item.cursor)).toEqual(['c1'])
    expect(onPage).toHaveBeenCalledTimes(1)
  })

  it('stops as stale before fetching when generation already changed', async () => {
    const fetcher = vi.fn(async () => page([], null))

    const result = await drainThreadHistory(
      drainOptions({ fetchPage: fetcher, getGeneration: () => 2 })
    )

    expect(result.status).toBe('stale')
    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('history buffer helpers', () => {
  it('keeps buffers immutable and dedupes buffered messages by ID in chronological order', () => {
    const origin = { cursor: 'c1', generation: 1 }
    const empty = emptyHistoryBuffer(origin)
    const first = appendHistoryPage(empty, record('c1', [message('m2', 2), message('m3', 3)], 'c2'))
    const second = appendHistoryPage(
      first,
      record('c2', [message('m1', 1), message('m2', 2, 'older copy')], null)
    )

    expect(empty.pages).toEqual([])
    expect(first.pages).toHaveLength(1)
    expect(second.pages).toHaveLength(2)
    expect(second.nextCursor).toBeNull()
    expect(bufferedMessages(second).map((item) => item.id)).toEqual(['m1', 'm2', 'm3'])
    expect(bufferedMessages(second).find((item) => item.id === 'm2')?.text).toBe('m2')
  })

  it('builds a combined search list without mutating live messages', () => {
    const origin = { cursor: 'c1', generation: 1 }
    const buffer = appendHistoryPage(
      emptyHistoryBuffer(origin),
      record('c1', [message('m2', 2, 'older'), message('m3', 3, 'older')], 'c2')
    )
    const live = [message('m1', 1, 'live'), message('m3', 3, 'live copy'), message('m4', 4)]

    const combined = combineLiveAndBufferedMessages(live, buffer)

    expect(combined.map((item) => item.id)).toEqual(['m1', 'm2', 'm3', 'm4'])
    expect(combined.find((item) => item.id === 'm3')?.text).toBe('live copy')
    expect(live).toHaveLength(3)
    expect(buffer.pages[0]?.messages.find((item) => item.id === 'm3')?.text).toBe('older')
  })

  it('detects cursor continuity and broken chains', () => {
    const continuous = [
      record('c1', [message('m3', 3)], 'c2'),
      record('c2', [message('m2', 2)], 'c3'),
      record('c3', [message('m1', 1)], null),
    ]
    expect(areHistoryPagesContinuous(continuous)).toBe(true)
    expect(areHistoryPagesContinuous(continuous, 'c1')).toBe(true)
    expect(areHistoryPagesContinuous(continuous, 'other')).toBe(false)
    expect(areHistoryPagesContinuous([])).toBe(true)

    const gap = [continuous[0]!, record('missing', [], null)]
    expect(areHistoryPagesContinuous(gap, 'c1')).toBe(false)

    const loop = [continuous[0]!, record('c2', [], 'c1')]
    expect(areHistoryPagesContinuous(loop, 'c1')).toBe(false)

    const pastEnd = [continuous[0]!, record('c2', [], null), record('c3', [], null)]
    expect(areHistoryPagesContinuous(pastEnd, 'c1')).toBe(false)

    const buffer: HistoryBuffer = {
      origin: { cursor: 'c1', generation: 1 },
      pages: continuous,
      nextCursor: null,
    }
    expect(isHistoryBufferContinuous(buffer)).toBe(true)
    expect(isHistoryBufferContinuous({ ...buffer, nextCursor: 'c4' })).toBe(false)
    expect(
      isHistoryBufferContinuous({
        origin: { cursor: 'c1', generation: 1 },
        pages: [],
        nextCursor: 'c1',
      })
    ).toBe(true)
  })
})

describe('planHistoryPromotion', () => {
  function threePageBuffer(): HistoryBuffer {
    const origin = { cursor: 'live', generation: 4 }
    let buffer = emptyHistoryBuffer(origin)
    buffer = appendHistoryPage(buffer, record('live', [message('m4', 4), message('m5', 5)], 'c2'))
    buffer = appendHistoryPage(buffer, record('c2', [message('m2', 2), message('m3', 3)], 'c3'))
    buffer = appendHistoryPage(buffer, record('c3', [message('m0', 0), message('m1', 1)], null))
    return buffer
  }

  it('includes only pages from the live cursor through the target page', () => {
    const buffer = threePageBuffer()

    const plan = planHistoryPromotion({
      buffer,
      liveCursor: 'live',
      targetID: 'm3',
      liveMessages: [message('m6', 6)],
    })

    expect(plan).not.toBeNull()
    expect(plan?.messages.map((item) => item.id)).toEqual(['m2', 'm3', 'm4', 'm5'])
    expect(plan?.nextCursor).toBe('c3')
  })

  it('promotes just the first page when the target is already in it', () => {
    const plan = planHistoryPromotion({
      buffer: threePageBuffer(),
      liveCursor: 'live',
      targetID: 'm5',
    })

    expect(plan?.messages.map((item) => item.id)).toEqual(['m4', 'm5'])
    expect(plan?.nextCursor).toBe('c2')
  })

  it('promotes every page and ends exhausted when the target is oldest', () => {
    const plan = planHistoryPromotion({
      buffer: threePageBuffer(),
      liveCursor: 'live',
      targetID: 'm0',
    })

    expect(plan?.messages.map((item) => item.id)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5'])
    expect(plan?.nextCursor).toBeNull()
  })

  it('returns null when the target is not in the buffer', () => {
    expect(
      planHistoryPromotion({
        buffer: threePageBuffer(),
        liveCursor: 'live',
        targetID: 'missing',
      })
    ).toBeNull()
  })

  it('returns null and reports live when the target is already live', () => {
    const live = [message('m5', 5, 'live copy')]

    expect(isTargetLive(live, 'm5')).toBe(true)
    expect(
      planHistoryPromotion({
        buffer: threePageBuffer(),
        liveCursor: 'live',
        targetID: 'm5',
        liveMessages: live,
      })
    ).toBeNull()
  })

  it('resumes from a live cursor that moved into the buffered pages', () => {
    const plan = planHistoryPromotion({
      buffer: threePageBuffer(),
      liveCursor: 'c2',
      targetID: 'm1',
      liveMessages: [message('m5', 5)],
    })

    expect(plan?.messages.map((item) => item.id)).toEqual(['m0', 'm1', 'm2', 'm3'])
    expect(plan?.nextCursor).toBeNull()
  })

  it('returns null when the live cursor is not on the buffer cursor chain', () => {
    expect(
      planHistoryPromotion({
        buffer: threePageBuffer(),
        liveCursor: 'newer-live-cursor',
        targetID: 'm5',
      })
    ).toBeNull()
  })

  it('dedupes overlapping pages while letting the nearer-live page win', () => {
    const origin = { cursor: 'live', generation: 4 }
    let buffer = emptyHistoryBuffer(origin)
    buffer = appendHistoryPage(
      buffer,
      record('live', [message('m2', 2, 'newer'), message('m3', 3)], 'c2')
    )
    buffer = appendHistoryPage(
      buffer,
      record('c2', [message('m1', 1), message('m2', 2, 'older')], null)
    )

    const plan = planHistoryPromotion({
      buffer,
      liveCursor: 'live',
      targetID: 'm2',
    })

    expect(plan?.messages.map((item) => item.id)).toEqual(['m2', 'm3'])
    expect(plan?.messages[0]?.text).toBe('newer')
    expect(plan?.nextCursor).toBe('c2')
  })
})
