import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import type { ClaraEvent } from '@clara/sdk'
import { invalidateForEvent } from '../src/query-invalidation.ts'

function event(type: string, data: Record<string, unknown>): ClaraEvent {
  return { id: 'evt', created: 1, type, data } as unknown as ClaraEvent
}

describe('invalidateForEvent', () => {
  it('invalidates session lists when a session is created', () => {
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const soon = vi.fn()

    invalidateForEvent(event('session.created', { sessionID: 'ses_1' }), queryClient, soon)

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['sessions'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['projects'] })
    expect(soon).toHaveBeenCalledWith('activity', ['activity', 'sessions'])
  })

  it('boots stale message pages on compaction', () => {
    const queryClient = new QueryClient()
    const reset = vi.spyOn(queryClient, 'resetQueries')

    invalidateForEvent(
      event('session.compaction.started', { sessionID: 'ses_1' }),
      queryClient,
      vi.fn()
    )

    expect(reset).toHaveBeenCalledWith({ queryKey: ['messages', 'ses_1'] })
  })

  it('debounces message invalidation for synthetic events', () => {
    const queryClient = new QueryClient()
    const soon = vi.fn()

    invalidateForEvent(event('session.synthetic', { sessionID: 'ses_1' }), queryClient, soon)

    expect(soon).toHaveBeenCalledWith('messages:ses_1', ['messages', 'ses_1'])
  })
})
