import { describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import type { ClaraEvent } from '@clara/sdk'
import { invalidateForEvent } from '../src/query-invalidation.ts'

function event(type: string, data: Record<string, unknown>): ClaraEvent {
  return { id: 'evt', created: 1, type, data } as unknown as ClaraEvent
}

const THREAD_REFRESH_EVENTS: Array<[string, Record<string, unknown>]> = [
  ['thread.execution.started', { threadID: 'thr_1' }],
  ['thread.inbox.delivered', { threadID: 'thr_1', inboxID: 'inbox_1' }],
  ['form.created', { form: { id: 'form_1', threadID: 'thr_1' } }],
  ['form.replied', { id: 'form_1', threadID: 'thr_1', answer: {} }],
  ['form.cancelled', { id: 'form_1', threadID: 'thr_1' }],
  ['thread.execution.succeeded', { threadID: 'thr_1' }],
  ['thread.execution.failed', { threadID: 'thr_1', error: { message: 'boom' } }],
  ['thread.execution.interrupted', { threadID: 'thr_1', reason: 'user' }],
  ['thread.idle', { threadID: 'thr_1' }],
  ['thread.worktree.changed', { threadID: 'thr_1', worktree: null }],
]

const NON_SUMMARY_EVENTS: Array<[string, Record<string, unknown>]> = [
  ['thread.text.delta', { threadID: 'thr_1', delta: 'a' }],
  ['thread.reasoning.delta', { threadID: 'thr_1', delta: 'a' }],
  ['thread.tool.input.delta', { threadID: 'thr_1', delta: 'a' }],
  ['thread.tool.progress', { threadID: 'thr_1' }],
  ['thread.usage.updated', { threadID: 'thr_1' }],
]

describe('invalidateForEvent', () => {
  it.each(THREAD_REFRESH_EVENTS)('refreshes thread lists on %s', (type, data) => {
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

    invalidateForEvent(event(type, data), queryClient, vi.fn())

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['threads'] })
  })

  it.each(NON_SUMMARY_EVENTS)('does not refresh thread lists on %s', (type, data) => {
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')
    const soon = vi.fn()

    invalidateForEvent(event(type, data), queryClient, soon)

    expect(invalidate).not.toHaveBeenCalledWith({ queryKey: ['threads'] })
    expect(soon).not.toHaveBeenCalledWith('activity', ['activity', 'threads'])
  })

  it('refreshes artifacts when a tool or a run finishes, not while a tool streams', () => {
    const soon = vi.fn()
    const send = (type: string) =>
      invalidateForEvent(event(type, { threadID: 'thr_1' }), new QueryClient(), soon)

    send('thread.tool.progress')
    expect(soon).not.toHaveBeenCalledWith('artifacts:thr_1', expect.anything())
    send('thread.tool.success')
    send('thread.idle')
    expect(soon.mock.calls.filter(([key]) => key === 'artifacts:thr_1')).toEqual([
      ['artifacts:thr_1', ['artifacts', 'thr_1']],
      ['artifacts:thr_1', ['artifacts', 'thr_1']],
    ])
  })

  it('refreshes only the stars of the thread that changed', () => {
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries')

    invalidateForEvent(event('thread.stars.updated', { threadID: 'thr_1' }), queryClient, vi.fn())

    expect(invalidate.mock.calls).toEqual([[{ queryKey: ['thread-stars', 'thr_1'] }]])
  })

  it('drops a prompt from the cached inbox as soon as it is delivered', () => {
    const queryClient = new QueryClient()
    queryClient.setQueryData(['thread-inbox', 'thr_1'], [{ id: 'inbox_1' }, { id: 'inbox_2' }])
    const soon = vi.fn()

    invalidateForEvent(
      event('thread.inbox.delivered', { threadID: 'thr_1', inboxID: 'inbox_1' }),
      queryClient,
      soon
    )

    expect(queryClient.getQueryData(['thread-inbox', 'thr_1'])).toEqual([{ id: 'inbox_2' }])
    expect(soon).toHaveBeenCalledWith('inbox:thr_1', ['thread-inbox', 'thr_1'])
  })

  it('refetches Git views when the thread changes worktree', () => {
    const soon = vi.fn()
    invalidateForEvent(
      event('thread.worktree.changed', { threadID: 'thr_1', worktree: { directory: '/work/x' } }),
      new QueryClient(),
      soon
    )
    expect(soon).toHaveBeenCalledWith('vcs', ['vcs'])
    expect(soon).toHaveBeenCalledWith('git-commits', ['git', 'commits'])
  })

  it('refreshes plan usage when a run finishes, not while it streams', () => {
    const finished = vi.fn()
    invalidateForEvent(
      event('thread.execution.succeeded', { threadID: 'thr_1' }),
      new QueryClient(),
      finished
    )
    expect(finished).toHaveBeenCalledWith('plan-usage', ['plan-usage'])

    const streaming = vi.fn()
    invalidateForEvent(
      event('thread.text.delta', { threadID: 'thr_1' }),
      new QueryClient(),
      streaming
    )
    expect(streaming).not.toHaveBeenCalledWith('plan-usage', ['plan-usage'])
  })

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
