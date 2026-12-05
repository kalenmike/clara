import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import type { ClaraEvent } from '@clara/sdk'
import { invalidateForEvent } from '../src/query-invalidation.ts'

function event(type: string, data: Record<string, unknown>): ClaraEvent {
  return { id: 'evt', created: 1, type, data } as unknown as ClaraEvent
}

describe('invalidateForEvent', () => {
  it('invalidates thread lists when a thread is created', () => {
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const soon = vi.fn()

    invalidateForEvent(event('thread.created', { threadID: 'thr_1' }), queryClient, soon)

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['threads'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['spaces'] })
    expect(soon).toHaveBeenCalledWith('activity', ['activity', 'threads'])
  })

  it('boots stale message pages on compaction', () => {
    const queryClient = new QueryClient()
    const reset = vi.spyOn(queryClient, 'resetQueries')

    invalidateForEvent(
      event('thread.compaction.started', { threadID: 'thr_1' }),
      queryClient,
      vi.fn()
    )

    expect(reset).toHaveBeenCalledWith({ queryKey: ['messages', 'thr_1'] })
  })

  it('debounces message invalidation for synthetic events', () => {
    const queryClient = new QueryClient()
    const soon = vi.fn()

    invalidateForEvent(event('thread.synthetic', { threadID: 'thr_1' }), queryClient, soon)

    expect(soon).toHaveBeenCalledWith('messages:thr_1', ['messages', 'thr_1'])
  })
})
